"""Persistent database-backed generation job manager with checkpoints, caching, and bounded concurrency."""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from contextlib import closing, contextmanager
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from core.ai.evaluator import evaluate_lecture_document
from core.ai.gemini_video import (
    GeminiVideoUnavailableError,
    analyze_youtube_video_with_gemini,
    format_video_evidence_as_transcript,
)
from core.ai.notes_generator import generate_structured_lecture
from core.ai.provider_router import redact_secrets
from core.ai.schemas import (
    Chapter,
    LectureDocument,
    SourceMetadata,
    format_seconds,
    render_lecture_document_to_markdown,
)
from core.config import get_settings
from core.db import begin_write, create_chat, get_db, postgres_enabled
from core.jobs import ACTIVE_JOB_STATUSES
from core.jobs.cache import build_cache_key, get_cached_payload, set_cached_payload
from core.media.audio_processor import (
    cleanup_audio_files,
    cleanup_upload,
    get_downloads_dir,
    process_uploaded_media,
    validate_uploaded_media_filename,
)
from core.media.transcriber import transcribe_all
from core.media.youtube_helper import (
    fetch_video_oembed_metadata,
    filter_transcript_by_timeline,
    parse_time_str_to_seconds,
    get_youtube_transcript_with_timestamps,
    normalize_youtube_url,
)
from core.security.guardrail import check_video_educational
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


def _remaining(conn, user_id):
    settings = get_settings()
    active = conn.execute(
        f"SELECT count(*) AS n FROM generation_jobs WHERE user_id=? AND status IN ({_ACTIVE})",
        (user_id, *ACTIVE_JOB_STATUSES),
    ).fetchone()["n"]
    if active >= settings.max_concurrent_jobs_per_user:
        raise QuotaExceededError("Another lecture is in progress. Wait for it to finish.")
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
        if job["source_type"] == "upload":
            path = _checkpoint(job_id).get("upload_path")
            _execute_upload_job(job_id, path, job["source_input"])
        else:
            _execute_youtube_job(job_id)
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
    with _transaction() as conn:
        row = conn.execute("SELECT id FROM generation_jobs WHERE id=? AND user_id=? "
                           "AND status='PARTIALLY_COMPLETED'", (job_id, user_id)).fetchone()
        if not row:
            raise ValueError("No interrupted lecture available to resume.")
        _remaining(conn, user_id)
        conn.execute("UPDATE generation_jobs SET status='QUEUED', error_message=NULL, "
                     "current_step='Resuming lecture', updated_at=? WHERE id=?", (_utc_now(), job_id))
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


def _generate_and_save_lecture(
    *,
    job: Dict[str, Any],
    evidence_text: str,
    source_meta: SourceMetadata,
    outline_meta: Dict[str, Any],
    usage: Dict[str, Any],
    building_step: str,
    on_validated=None,
) -> bool:
    """Shared outline -> chapter -> validation -> finalize flow for YouTube and upload jobs."""
    job_id = job["id"]
    user_id = job["user_id"]
    language = job["language"]
    note_style = job["note_style"]
    subject_hint = job.get("subject_hint")
    folder_id = job.get("folder_id")
    partial_chapters: List[Dict[str, Any]] = []

    def _on_outline(outline):
        _update_job(
            job_id,
            status="GENERATING_NOTES",
            current_step=f"Identified {len(outline.chapters)} chapters. Generating chapter 1 of {len(outline.chapters)}...",
            total_chapters=len(outline.chapters),
            completed_chapters=job["completed_chapters"],
            metadata={**outline_meta, "title": outline.title, "subject": subject_hint or outline.subject},
        )

    def _on_chapter(ch: Chapter, done_count: int, total_count: int):
        partial_chapters.append(ch.model_dump())
        step = (
            f"Generating chapter {min(done_count + 1, total_count)} of {total_count}"
            if done_count < total_count
            else "All chapters drafted"
        )
        _update_job(
            job_id,
            status="GENERATING_NOTES",
            current_step=step,
            total_chapters=total_count,
            completed_chapters=done_count,
            partial_result={"chapters": partial_chapters},
        )

    doc = generate_structured_lecture(
        evidence_text=evidence_text,
        language=language,
        note_style=note_style,
        source_meta=source_meta,
        subject_hint=subject_hint,
        job_id=job_id,
        checkpoint=_resume_plan(job),
        save_plan=lambda plan: _save_checkpoint(job_id, plan=json.dumps(plan)),
        on_outline_ready=_on_outline,
        on_chapter_ready=_on_chapter,
        is_cancelled=lambda: _is_job_cancelled(job_id),
    )
    if _is_job_cancelled(job_id):
        return False
    if not doc.chapters:
        raise ValueError("No study chapters could be generated from this lecture.")

    _update_job(job_id, status="VALIDATING_OUTPUT", current_step="Checking note accuracy and structure")
    eval_report = _validate_document(doc)
    incomplete_translation = doc.language == "bilingual" and any(
        b.type == "warning" and b.title == "Translation unavailable"
        for ch in doc.chapters for c in ch.concepts for b in c.blocks
    )
    if on_validated and not incomplete_translation:
        on_validated(doc)

    _update_job(job_id, status="BUILDING_RAG_INDEX", current_step=building_step)
    if _is_job_cancelled(job_id):
        return False
    _save_completed_lecture(user_id, doc, note_style, folder_id, eval_report, job_id, usage)
    return True


def _execute_youtube_job(job_id: str) -> None:
    job = get_job(job_id)
    if not job:
        return
    settings = get_settings()
    user_id = job["user_id"]
    video_id = job["normalized_video_id"]
    canonical_url = job["source_input"]
    language = job["language"]
    note_style = job["note_style"]
    timeline_mode = job.get("timeline_mode") or "full"
    start_time = job.get("start_time")
    end_time = job.get("end_time")
    subject_hint = job.get("subject_hint")
    folder_id = job.get("folder_id")
    force_regenerate = bool(job.get("force_regenerate"))

    try:
        if _is_job_cancelled(job_id):
            return

        clip_seconds = None
        if timeline_mode == "custom" and end_time:
            clip_seconds = parse_time_str_to_seconds(end_time) - parse_time_str_to_seconds(start_time)
            if not 0 < clip_seconds <= settings.max_video_duration_minutes * 60:
                raise ValueError("Select a valid, shorter timeline range.")

        # 1. VALIDATING & METADATA CACHE
        _update_job(job_id, status="VALIDATING", current_step="Validating YouTube video")
        meta_key = build_cache_key("metadata", video_id)
        video_meta = None if force_regenerate else get_cached_payload(meta_key)
        if not video_meta:
            video_meta = fetch_video_oembed_metadata(canonical_url)
            if video_meta and video_meta.get("duration_seconds") and video_meta.get("public") is not False:
                set_cached_payload(meta_key, "metadata", video_id, video_meta, ttl_days=7)

        if video_meta and video_meta.get("public") is False:
            raise ValueError(
                "This YouTube video appears private, deleted, or unavailable. Only public YouTube lectures are supported."
            )

        runtime = (video_meta or {}).get("duration_seconds")
        lower = parse_time_str_to_seconds(start_time) if timeline_mode == "custom" else 0
        upper = parse_time_str_to_seconds(end_time) if timeline_mode == "custom" and end_time else runtime
        if runtime and (lower >= runtime or upper > runtime):
            raise ValueError("The selected range exceeds the video duration.")
        if upper and upper - lower > settings.max_video_duration_minutes * 60:
            raise ValueError("Video exceeds the duration limit. Select a shorter timeline.")
        _update_job(job_id, metadata=video_meta or {"title": canonical_url})

        # 2. CHECK STRUCTURED NOTES CACHE FIRST (avoids all redundant AI calls)
        notes_key = build_cache_key(
            "notes",
            video_id,
            timeline_start=start_time if timeline_mode == "custom" else None,
            timeline_end=end_time if timeline_mode == "custom" else None,
            language=language,
            note_format=note_style,
            subject_hint=subject_hint,
        )
        if not force_regenerate and not job["completed_chapters"]:
            cached_doc_dict = get_cached_payload(notes_key)
            if cached_doc_dict and cached_doc_dict.get("source", {}).get("durationSeconds") == runtime:
                _update_job(job_id, status="BUILDING_RAG_INDEX", current_step="Preparing cached lecture workspace")
                doc = LectureDocument.model_validate(cached_doc_dict)
                if subject_hint:
                    doc.subject = subject_hint
                eval_report = _validate_document(doc)
                if _is_job_cancelled(job_id):
                    return
                _save_completed_lecture(
                    user_id,
                    doc,
                    note_style,
                    folder_id,
                    eval_report,
                    job_id,
                    {"action": "generation_cache_hit", "provider": "cache", "model": "cache"},
                )
                return

        if _is_job_cancelled(job_id):
            return

        # 3. ANALYZING_VIDEO (Gemini Direct Video Understanding -> Authorized Transcript Fallback)
        _update_job(job_id, status="ANALYZING_VIDEO", current_step="Analyzing video with Gemini multimodal AI")
        evidence_key = build_cache_key(
            "evidence",
            video_id,
            timeline_start=start_time if timeline_mode == "custom" else None,
            timeline_end=end_time if timeline_mode == "custom" else None,
        )
        saved = _checkpoint(job_id).get("transcript")
        cached_evidence = json.loads(saved) if saved else (
            None if force_regenerate else get_cached_payload(evidence_key)
        )

        evidence_text = ""
        ingestion_method = "gemini_video"
        detected_title = (video_meta or {}).get("title")
        detected_channel = (video_meta or {}).get("channel")
        detected_subject = None
        duration_sec = runtime
        gemini_is_edu = None
        gemini_edu_reason = None

        if cached_evidence and (cached_evidence.get("timeline_version") != 2 or
                                cached_evidence.get("duration_seconds") != runtime):
            cached_evidence = None
        if cached_evidence:
            evidence_text = cached_evidence.get("evidence_text", "")
            ingestion_method = cached_evidence.get("ingestion_method", "gemini_video")
            detected_title = cached_evidence.get("title") or detected_title
            duration_sec = cached_evidence.get("duration_seconds")
            gemini_is_edu = cached_evidence.get("is_educational")
            gemini_edu_reason = cached_evidence.get("educational_reason")
            subject_hint = subject_hint or cached_evidence.get("subject")
        else:
            models = settings.get_gemini_model_candidates(light=False) if settings.has_gemini() else []
            # Try captions immediately after the first failure, before sending
            # another expensive video request. Never retry a cancelled job.
            attempts = [*models[:1], None, *models[1:]] if runtime else [None]
            errors = []
            for index, model in enumerate(attempts):
                if _is_job_cancelled(job_id):
                    return
                if model is None:
                    _update_job(job_id, current_step="Checking available YouTube captions")
                    transcript = get_youtube_transcript_with_timestamps(canonical_url)
                    if not transcript or not transcript.strip():
                        continue
                    if timeline_mode == "custom" and (start_time or end_time):
                        transcript = filter_transcript_by_timeline(transcript, start_time, end_time)
                        if not transcript.strip():
                            raise ValueError("No captions in the requested timeline. Select a different range.")
                    if not runtime:
                        last = transcript.strip().splitlines()[-1].split("]", 1)[0]
                        if parse_time_str_to_seconds(last) - lower >= settings.max_video_duration_minutes * 60:
                            raise ValueError("Captions exceed the duration limit. Select a shorter timeline.")
                    evidence_text = transcript
                    ingestion_method = "youtube_transcript"
                    break

                if index:
                    _update_job(job_id, current_step="Retrying video analysis with fewer frames")
                try:
                    extracted = analyze_youtube_video_with_gemini(
                        canonical_url=canonical_url,
                        start_time=start_time if timeline_mode == "custom" else None,
                        end_time=end_time if timeline_mode == "custom" and end_time else f"{runtime // 60}:{runtime % 60:02d}",
                        job_id=job_id,
                        model_name=model,
                        reduced_sampling=index > 0,
                    )
                except GeminiVideoUnavailableError as exc:
                    errors.append(str(exc))
                    logger.info("Video analysis failed on %s: %s", model, exc)
                    continue

                extracted.segments = [
                    seg.model_copy(update={"startTime": max(lower, seg.startTime),
                                           "endTime": min(upper, seg.endTime)})
                    for seg in extracted.segments
                    if max(lower, seg.startTime) < min(upper, seg.endTime)
                ]
                evidence_text = format_video_evidence_as_transcript(extracted)
                if not evidence_text:
                    errors.append("Gemini returned no lecture content.")
                    continue
                detected_title = extracted.videoTitle or detected_title
                gemini_is_edu = extracted.isEducational
                gemini_edu_reason = extracted.educationalReason
                detected_subject = extracted.detectedSubject
                subject_hint = subject_hint or detected_subject
                break
            else:
                if not runtime:
                    raise ValueError("Cannot verify YouTube runtime or retrieve captions. "
                                     "Configure YOUTUBE_DATA_API_KEY or upload the lecture.")
                reason = errors[0] if errors else "Direct video analysis is not configured."
                raise ValueError(f"{reason} YouTube captions could not be retrieved. "
                                 "You can also upload an authorized audio or video file.")

            set_cached_payload(
                evidence_key,
                "evidence",
                video_id,
                {
                    "evidence_text": evidence_text,
                    "ingestion_method": ingestion_method,
                    "title": detected_title,
                    "duration_seconds": duration_sec, "timeline_version": 2,
                    "is_educational": gemini_is_edu,
                    "educational_reason": gemini_edu_reason,
                    "subject": detected_subject,
                },
                ttl_days=14,
            )

        if _is_job_cancelled(job_id):
            return

        # 4. CHECKING_EDUCATIONAL_CONTENT
        _update_job(job_id, status="CHECKING_EDUCATIONAL_CONTENT", current_step="Checking educational content")
        is_edu, guardrail_msg = check_video_educational(
            evidence_text,
            title=detected_title or canonical_url,
            gemini_is_educational=gemini_is_edu,
            gemini_reason=gemini_edu_reason,
        )
        if not is_edu:
            raise ValueError(guardrail_msg)

        _save_checkpoint(
            job_id,
            transcript=json.dumps({
                "evidence_text": evidence_text,
                "ingestion_method": ingestion_method,
                "title": detected_title,
                "duration_seconds": duration_sec, "timeline_version": 2,
                "is_educational": gemini_is_edu,
                "educational_reason": gemini_edu_reason,
                "subject": subject_hint,
            }),
        )

        # 5. IDENTIFYING_CHAPTERS -> GENERATING_NOTES -> VALIDATING_OUTPUT -> SAVE
        _update_job(job_id, status="IDENTIFYING_CHAPTERS", current_step="Identifying subject and topic chapters")
        source_meta = SourceMetadata(
            type="playlist_item" if job["source_type"] == "playlist_item" else "youtube",
            videoId=video_id,
            url=canonical_url,
            title=detected_title,
            channel=detected_channel,
            durationSeconds=duration_sec, rangeStart=lower, rangeEnd=upper,
            ingestionMethod=ingestion_method,  # type: ignore[arg-type]
        )
        job["subject_hint"] = subject_hint
        _generate_and_save_lecture(
            job=job,
            evidence_text=evidence_text,
            source_meta=source_meta,
            outline_meta={**(video_meta or {}), "ingestion_method": ingestion_method},
            usage={
                "duration": duration_sec or 0,
                "provider": ingestion_method,
                "model": settings.gemini_model if settings.has_gemini() else settings.groq_model,
            },
            building_step="Preparing study workspace and doubt tutor",
            on_validated=lambda doc: set_cached_payload(notes_key, "notes", video_id, doc.model_dump(), ttl_days=14),
        )
    except Exception as exc:
        logger.exception("Job %s failed", job_id)
        if not _is_job_cancelled(job_id):
            _fail_job(job_id, exc)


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


def _execute_upload_job(job_id: str, temp_file_path: str, original_filename: str) -> None:
    job = get_job(job_id)
    if not job:
        return
    settings = get_settings()
    language = job["language"]
    chunks: List[str] = []

    try:
        if _is_job_cancelled(job_id):
            return
        _update_job(job_id, status="VALIDATING", current_step="Validating uploaded media file")
        _update_job(job_id, status="ANALYZING_VIDEO", current_step="Transcribing uploaded audio via Groq Whisper")
        transcript = _checkpoint(job_id).get("transcript")
        if not transcript:
            if postgres_enabled():
                temp_file_path = _restore_upload(job_id, original_filename)
            if not temp_file_path or not os.path.isfile(temp_file_path):
                raise ValueError("Original upload unavailable. Please upload it again.")
            chunks = process_uploaded_media(temp_file_path)
            transcript = transcribe_all(chunks, language=language, auto_cleanup=True)
            _save_checkpoint(job_id, transcript=transcript)
        if not transcript or not transcript.strip():
            raise ValueError("Could not extract spoken speech from the uploaded media file.")

        if _is_job_cancelled(job_id):
            return

        _update_job(job_id, status="CHECKING_EDUCATIONAL_CONTENT", current_step="Checking educational content")
        is_edu, guardrail_msg = check_video_educational(transcript, title=original_filename)
        if not is_edu:
            raise ValueError(guardrail_msg)

        _update_job(job_id, status="IDENTIFYING_CHAPTERS", current_step="Identifying lecture chapters")
        source_meta = SourceMetadata(
            type="upload",
            title=original_filename,
            ingestionMethod="groq_whisper",
        )
        _generate_and_save_lecture(
            job=job,
            evidence_text=transcript,
            source_meta=source_meta,
            outline_meta={},
            usage={"provider": "groq_whisper", "model": settings.groq_model},
            building_step="Preparing study workspace",
        )
    except Exception as exc:
        logger.exception("Upload job %s failed", job_id)
        if not _is_job_cancelled(job_id):
            _fail_job(job_id, exc)
    finally:
        cleanup_audio_files(chunks)
        if temp_file_path:
            cleanup_upload(temp_file_path)
