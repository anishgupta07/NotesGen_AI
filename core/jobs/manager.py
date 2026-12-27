"""Persistent database-backed generation job manager with checkpoints, caching, and bounded concurrency."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from contextlib import closing, contextmanager
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from core.ai.evaluator import evaluate_lecture_document
from core.ai.provider_router import redact_secrets
from core.ai.note_schemas import (
    LectureDocument,
    render_lecture_document_to_markdown,
)
from core.config import get_settings, is_owner_id
from core.db import begin_write, create_chat, get_db, postgres_enabled
from core.jobs import ACTIVE_JOB_STATUSES
from core.media.audio_processor import (
    cleanup_upload,
    get_downloads_dir,
    validate_uploaded_media_filename,
)
from core.media.youtube_helper import normalize_youtube_url
from core.security.rate_limiter import QuotaExceededError
from core.rag.isolated_engine import build_isolated_vector_store

logger = logging.getLogger("notesgen.jobs")

_EXECUTOR = ThreadPoolExecutor(max_workers=2, thread_name_prefix="notesgen-worker")
_ACTIVE = ",".join("?" for _ in ACTIVE_JOB_STATUSES)
_TERMINAL_STATUSES = ("COMPLETED", "FAILED", "CANCELLED", "PARTIALLY_COMPLETED")


@contextmanager
def _transaction():
    with closing(get_db()) as conn, conn:
        begin_write(conn)
        yield conn


def _remaining(conn, user_id: str) -> int | None:
    """None leaves the playlist slice unbounded while preserving worker limits."""
    settings = get_settings()
    active = conn.execute(
        f"SELECT count(*) AS n FROM generation_jobs WHERE user_id=? AND status IN ({_ACTIVE})",
        (user_id, *ACTIVE_JOB_STATUSES),
    ).fetchone()["n"]
    if active >= settings.max_concurrent_jobs_per_user:
        raise QuotaExceededError("Another lecture is in progress. Wait for it to finish.")
    if is_owner_id(user_id):
        return None
    reserved = conn.execute(
        "SELECT count(*) AS n FROM generation_jobs WHERE user_id=? AND status='WAITING'", (user_id,)
    ).fetchone()["n"]
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    used = conn.execute(
        "SELECT count(*) AS n FROM usage_records WHERE user_id=? AND action_type='generation' AND date_key=?",
        (user_id, today),
    ).fetchone()["n"]
    remaining = settings.daily_generation_limit - used - active - reserved
    if remaining <= 0:
        raise QuotaExceededError("Daily generation limit reached. Quota resets at midnight UTC.")
    return remaining


def _checkpoint(job_id):
    with closing(get_db()) as conn:
        row = conn.execute("SELECT * FROM job_checkpoints WHERE job_id=?", (job_id,)).fetchone()
        return dict(row) if row else {}


def _save_checkpoint(job_id, **values):
    with _transaction() as conn:
        conn.execute("INSERT INTO job_checkpoints(job_id) VALUES (?) ON CONFLICT DO NOTHING", (job_id,))
        for field, value in values.items():
            if field not in {"plan", "transcript"}:
                raise ValueError("Unknown checkpoint field")
            conn.execute(f"UPDATE job_checkpoints SET {field}=? WHERE job_id=?", (value, job_id))
            if field == "transcript" and value and postgres_enabled():
                conn.execute("DELETE FROM pending_uploads WHERE job_id=?", (job_id,))


def _resume_plan(job):
    plan = json.loads(_checkpoint(job["id"]).get("plan") or "{}")
    plan["chapters"] = (job.get("partial_result") or {}).get("chapters", [])
    return plan


def _validate_document(doc):
    report = evaluate_lecture_document(doc)
    metrics = report["metrics"]
    if (not doc.chapters or any(not c.concepts for c in doc.chapters)
            or any(metrics[k] < 1 for k in ("structural_validity", "concept_coverage", "timestamp_accuracy"))):
        raise ValueError("Incomplete notes or invalid timestamps. Please regenerate the lecture.")
    return report


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def recover_stale_jobs() -> int:
    """Called once before serving requests in the single-worker deployment."""
    with _transaction() as conn:
        rows = conn.execute(
            f"SELECT id FROM generation_jobs WHERE status IN ({_ACTIVE})", ACTIVE_JOB_STATUSES
        ).fetchall()
        conn.execute(
            f"UPDATE generation_jobs SET status='QUEUED', current_step='Resuming after restart' "
            f"WHERE status IN ({_ACTIVE})", ACTIVE_JOB_STATUSES
        )
    return len(rows)


def start_pending_jobs():
    with closing(get_db()) as conn:
        pending = conn.execute("SELECT id FROM generation_jobs WHERE status='QUEUED'").fetchall()
        waiting = conn.execute("SELECT DISTINCT user_id FROM generation_jobs WHERE status='WAITING'").fetchall()
    for row in pending:
        _EXECUTOR.submit(_run_job, row["id"])
    for row in waiting:
        _advance_playlist(row["user_id"])


def _advance_playlist(user_id):
    with _transaction() as conn:
        if conn.execute(f"SELECT 1 FROM generation_jobs WHERE user_id=? AND status IN ({_ACTIVE})",
                        (user_id, *ACTIVE_JOB_STATUSES)).fetchone():
            return
        row = conn.execute("SELECT id FROM generation_jobs WHERE user_id=? AND status='WAITING' "
                           "ORDER BY created_at, id LIMIT 1", (user_id,)).fetchone()
        if not row:
            return
        conn.execute("UPDATE generation_jobs SET status='QUEUED' WHERE id=?", (row["id"],))
    _EXECUTOR.submit(_run_job, row["id"])


def _run_job(job_id):
    with _transaction() as conn:
        if not conn.execute("UPDATE generation_jobs SET status='VALIDATING' WHERE id=? AND status='QUEUED'",
                            (job_id,)).rowcount:
            return
    job = get_job(job_id)
    if not job:
        return
    try:
        from core.graphs.lecture import run_lecture

        run_lecture(job)
    except Exception as exc:
        logger.exception("Worker failed for %s", job_id)
        _fail_job(job_id, exc)
    finally:
        with _transaction() as conn:
            conn.execute("DELETE FROM job_checkpoints WHERE job_id=? AND EXISTS "
                         "(SELECT 1 FROM generation_jobs WHERE id=? AND status IN ('COMPLETED','CANCELLED','FAILED'))",
                         (job_id, job_id))
        _advance_playlist(job["user_id"])


def _fail_job(job_id, exc):
    job = get_job(job_id)
    if job and job["status"] in ACTIVE_JOB_STATUSES:
        partial = 0 < job["completed_chapters"] < job["total_chapters"]
        _update_job(job_id, status="PARTIALLY_COMPLETED" if partial else "FAILED",
                    current_step="Chapter generation interrupted" if partial else "Failed",
                    error_message=str(exc))


def resume_job(job_id, user_id):
    should_start = False
    with _transaction() as conn:
        row = conn.execute(
            "SELECT id, status FROM generation_jobs WHERE id=? AND user_id=?",
            (job_id, user_id),
        ).fetchone()
        if not row:
            raise ValueError("No interrupted lecture available to resume.")
        status = row["status"]
        # Re-attach seamlessly on double-clicks or if another tab/restart already resumed this job.
        if status in ACTIVE_JOB_STATUSES or status == "COMPLETED":
            return get_job(job_id, user_id)
        if status != "PARTIALLY_COMPLETED":
            raise ValueError("No interrupted lecture available to resume.")
        _remaining(conn, user_id)
        conn.execute("UPDATE generation_jobs SET status='QUEUED', error_message=NULL, "
                     "current_step='Resuming lecture', updated_at=? WHERE id=?", (_utc_now(), job_id))
        should_start = True
    if should_start:
        _EXECUTOR.submit(_run_job, job_id)
    return get_job(job_id, user_id)


def _hydrate_job_row(row: Any) -> Dict[str, Any]:
    d = dict(row)
    if "force_regenerate" in d:
        d["force_regenerate"] = bool(d.get("force_regenerate"))
    for jf, key in (("partial_result_json", "partial_result"), ("metadata_json", "metadata")):
        if jf not in d:
            continue
        raw = d.pop(jf, None)
        try:
            d[key] = json.loads(raw) if raw else None
        except (TypeError, ValueError):
            d[key] = None
    return d


def get_job(job_id: str, user_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
    with closing(get_db()) as conn:
        if user_id:
            row = conn.execute(
                "SELECT * FROM generation_jobs WHERE id = ? AND user_id = ?",
                (job_id, user_id),
            ).fetchone()
        else:
            row = conn.execute("SELECT * FROM generation_jobs WHERE id = ?", (job_id,)).fetchone()
    return _hydrate_job_row(row) if row else None


def get_job_status(job_id: str, user_id: str) -> Optional[Dict[str, Any]]:
    """Lightweight status query for SSE polling without loading full partial_result_json."""
    with closing(get_db()) as conn:
        row = conn.execute(
            """SELECT id, status, completed_chapters, current_step, chat_id
               FROM generation_jobs WHERE id = ? AND user_id = ?""",
            (job_id, user_id),
        ).fetchone()
    return dict(row) if row else None


def list_user_jobs(user_id: str, limit: int = 20) -> List[Dict[str, Any]]:
    with closing(get_db()) as conn:
        rows = conn.execute(
            """
            SELECT id, user_id, status, source_type, source_input, normalized_video_id,
                   language, note_style, current_step, total_chapters, completed_chapters,
                   chat_id, error_message, metadata_json, created_at, updated_at
            FROM generation_jobs
            WHERE user_id = ?
            ORDER BY CASE WHEN status IN ('COMPLETED','FAILED','CANCELLED','PARTIALLY_COMPLETED') THEN 2
                          WHEN status='WAITING' THEN 1 ELSE 0 END, created_at DESC
            LIMIT ?
            """,
            (user_id, limit),
        ).fetchall()
    return [_hydrate_job_row(r) for r in rows]


def _update_job(
    job_id: str,
    status: Optional[str] = None,
    current_step: Optional[str] = None,
    total_chapters: Optional[int] = None,
    completed_chapters: Optional[int] = None,
    partial_result: Optional[Dict[str, Any]] = None,
    metadata: Optional[Dict[str, Any]] = None,
    chat_id: Optional[str] = None,
    error_message: Optional[str] = None,
) -> None:
    fields: List[str] = ["updated_at = ?"]
    params: List[Any] = [_utc_now()]
    if status is not None:
        fields.append("status = ?")
        params.append(status)
    if current_step is not None:
        fields.append("current_step = ?")
        params.append(current_step)
    if total_chapters is not None:
        fields.append("total_chapters = ?")
        params.append(total_chapters)
    if completed_chapters is not None:
        fields.append("completed_chapters = ?")
        params.append(completed_chapters)
    if partial_result is not None:
        fields.append("partial_result_json = ?")
        params.append(json.dumps(partial_result, ensure_ascii=False))
    if metadata is not None:
        fields.append("metadata_json = ?")
        params.append(json.dumps(metadata, ensure_ascii=False))
    if chat_id is not None:
        fields.append("chat_id = ?")
        params.append(chat_id)
    if error_message is not None:
        fields.append("error_message = ?")
        params.append(redact_secrets(error_message)[:500])

    params.append(job_id)
    with closing(get_db()) as conn, conn:
        conn.execute(
            f"UPDATE generation_jobs SET {', '.join(fields)} WHERE id = ? AND status NOT IN ('CANCELLED','COMPLETED','FAILED')",
            tuple(params),
        )


def _is_job_cancelled(job_id: str) -> bool:
    with closing(get_db()) as conn:
        row = conn.execute("SELECT status FROM generation_jobs WHERE id = ?", (job_id,)).fetchone()
    return bool(row and row["status"] == "CANCELLED")


def cancel_job(job_id: str, user_id: str) -> Optional[Dict[str, Any]]:
    job = get_job(job_id, user_id=user_id)
    if not job:
        return None
    if job["status"] in _TERMINAL_STATUSES:
        return job
    with _transaction() as conn:
        changed = conn.execute(
            f"UPDATE generation_jobs SET status='CANCELLED', current_step='Cancelled by user', updated_at=? "
            f"WHERE id=? AND user_id=? AND status IN ({_ACTIVE},'WAITING') AND status!='BUILDING_RAG_INDEX'",
            (_utc_now(), job_id, user_id, *ACTIVE_JOB_STATUSES),
        ).rowcount
    if changed:
        if job["source_type"] == "upload" and job["status"] == "QUEUED":
            path = _checkpoint(job_id).get("upload_path")
            if path:
                cleanup_upload(path)
            with _transaction() as conn:
                conn.execute("DELETE FROM job_checkpoints WHERE job_id=?", (job_id,))
        # Running worker threads advance the playlist in `_run_job`'s finally block once exited.
        if job["status"] in {"QUEUED", "WAITING"}:
            _advance_playlist(user_id)
    return get_job(job_id, user_id)


def enqueue_youtube_job(
    user_id: str,
    url: str,
    language: str = "english",
    note_style: str = "detailed",
    timeline_mode: str = "full",
    start_time: Optional[str] = None,
    end_time: Optional[str] = None,
    subject_hint: Optional[str] = None,
    folder_id: Optional[str] = None,
    force_regenerate: bool = False,
    source_type: str = "youtube",
    run_async: bool = True,
    playlist_urls: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Validate URL, check duplicate/quota, create persistent job, and launch worker."""
    norm = normalize_youtube_url(url)
    if norm.kind != "video" or not norm.video_id:
        raise ValueError("Please provide a valid YouTube video URL (use Playlist discovery for playlist links).")

    urls = playlist_urls or [url]
    with _transaction() as conn:
        if not playlist_urls:
            duplicate = conn.execute(
                f"""SELECT * FROM generation_jobs WHERE user_id=? AND normalized_video_id=?
                    AND language=? AND note_style=? AND timeline_mode=? AND start_time IS NOT DISTINCT FROM ?
                    AND end_time IS NOT DISTINCT FROM ? AND subject_hint IS NOT DISTINCT FROM ? AND folder_id IS NOT DISTINCT FROM ? AND force_regenerate=?
                    AND status IN ({_ACTIVE})""",
                (user_id, norm.video_id, language, note_style, timeline_mode, start_time, end_time,
                 subject_hint, folder_id, int(force_regenerate), *ACTIVE_JOB_STATUSES),
            ).fetchone()
            if duplicate:
                return _hydrate_job_row(duplicate)
        selected = urls[:_remaining(conn, user_id)]
        first = str(uuid.uuid4())
        for index, item in enumerate(selected):
            video = normalize_youtube_url(item)
            if video.kind != "video" or not video.video_id:
                raise ValueError("Invalid video in playlist.")
            now = _utc_now()
            conn.execute(
                """INSERT INTO generation_jobs (
                    id, user_id, status, source_type, source_input, normalized_video_id,
                    language, note_style, timeline_mode, start_time, end_time, subject_hint,
                    folder_id, force_regenerate, current_step, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (str(uuid.uuid4()) if index else first, user_id, "WAITING" if index else "QUEUED",
                 source_type, video.canonical_url, video.video_id, language, note_style, timeline_mode,
                 start_time, end_time, subject_hint, folder_id, int(force_regenerate),
                 "Queued for processing", now, now),
            )
    if run_async:
        _EXECUTOR.submit(_run_job, first)
    else:
        _run_job(first)
    job = get_job(first, user_id)
    if playlist_urls:
        return {"started_job": job, "accepted_urls": selected, "deferred_urls": selected[1:],
                "skipped_due_to_quota": urls[len(selected):]}
    return job


def enqueue_upload_job(
    user_id: str,
    temp_file_path: str,
    original_filename: str,
    language: str = "english",
    note_style: str = "detailed",
    subject_hint: Optional[str] = None,
    folder_id: Optional[str] = None,
    run_async: bool = True,
) -> Dict[str, Any]:
    """Create persistent job for an uploaded audio/video file (never cached publicly)."""
    job_id = str(uuid.uuid4())
    now = _utc_now()
    with _transaction() as conn:
        _remaining(conn, user_id)
        conn.execute(
            """
            INSERT INTO generation_jobs (
                id, user_id, status, source_type, source_input, normalized_video_id,
                language, note_style, timeline_mode, subject_hint, folder_id,
                current_step, metadata_json, created_at, updated_at
            )
            VALUES (?, ?, 'QUEUED', 'upload', ?, NULL, ?, ?, 'full', ?, ?, 'Queued uploaded lecture', ?, ?, ?)
            """,
            (
                job_id,
                user_id,
                original_filename,
                language,
                note_style,
                subject_hint,
                folder_id,
                json.dumps({"filename": original_filename}),
                now,
                now,
            ),
        )
        if postgres_enabled():
            conn.execute("INSERT INTO job_checkpoints(job_id) VALUES (?)", (job_id,))
            with open(temp_file_path, "rb") as source:
                for part, chunk in enumerate(iter(lambda: source.read(1024 * 1024), b"")):
                    conn.execute("INSERT INTO pending_uploads(job_id,part,payload) VALUES (?,?,?)",
                                 (job_id, part, chunk))
        else:
            conn.execute("INSERT INTO job_checkpoints(job_id, upload_path) VALUES (?, ?)", (job_id, temp_file_path))
    if postgres_enabled():
        cleanup_upload(temp_file_path)

    if run_async:
        _EXECUTOR.submit(_run_job, job_id)
    else:
        _run_job(job_id)

    return get_job(job_id, user_id=user_id) or {"id": job_id, "status": "QUEUED"}


def _save_completed_lecture(
    user_id: str,
    doc: LectureDocument,
    note_style: str,
    folder_id: Optional[str],
    eval_report: Dict[str, Any],
    job_id: str,
    usage: Dict[str, Any],
) -> Dict[str, Any]:
    markdown_notes = render_lecture_document_to_markdown(doc)
    chat_id = str(uuid.uuid4())
    if not postgres_enabled():
        build_isolated_vector_store(
            chat_id=chat_id, transcript=doc.evidenceTranscript, structured_doc=doc, user_id=user_id,
        )
    return create_chat(
        chat_id=chat_id, generation_job_id=job_id, usage=usage,
        user_id=user_id,
        title=doc.title,
        video_url=doc.source.url or doc.source.title or "Lecture",
        language=doc.language,
        note_style=note_style,
        notes=markdown_notes,
        transcript=doc.evidenceTranscript,
        subject=doc.subject,
        folder_id=folder_id,
        schema_version=2,
        structured_notes=doc.model_dump(),
        revision_notes=[r.model_dump() for r in doc.revisionSummary],
        practice_questions=[q.model_dump() for q in doc.practiceBank],
        source_type=doc.source.type,
        source_metadata=doc.source.model_dump(),
        coverage_report={**doc.coverage.model_dump(), "evaluation": eval_report},
    )


def _restore_upload(job_id, filename):
    ext = validate_uploaded_media_filename(filename)
    path = Path(get_downloads_dir()) / ("job-" + uuid.uuid4().hex) / ("input" + ext)
    path.parent.mkdir()
    try:
        with get_db() as conn, conn.cursor(name="upload_parts") as cursor, path.open("xb") as out:
            cursor.itersize = 1
            cursor.execute("SELECT payload FROM pending_uploads WHERE job_id=%s ORDER BY part", (job_id,))
            for row in cursor:
                out.write(row["payload"])
            if not out.tell():
                raise ValueError("Original upload unavailable. Please upload it again.")
        return str(path)
    except BaseException:
        cleanup_upload(str(path))
        raise
