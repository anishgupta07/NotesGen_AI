"""Persistent SQLite-backed generation job manager with checkpoints, caching, and bounded concurrency."""

from __future__ import annotations

import json
import logging
import os
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from core.audio_processor import cleanup_audio_files, cleanup_downloads_dir, process_uploaded_media
from core.cache import build_cache_key, get_cached_payload, set_cached_payload
from core.config import get_settings
from core.db import create_chat, get_db, record_usage
from core.evaluator import evaluate_lecture_document
from core.gemini_video import (
    GeminiVideoUnavailableError,
    analyze_youtube_video_with_gemini,
    format_video_evidence_as_transcript,
)
from core.guardrail import check_video_educational
from core.notes_generator import generate_structured_lecture
from core.provider_router import redact_secrets
from core.rate_limiter import QuotaExceededError, check_user_generation_quota
from core.schemas import (
    Chapter,
    LectureDocument,
    SourceMetadata,
    format_seconds,
    render_lecture_document_to_markdown,
)
from core.transcriber import transcribe_all
from core.youtube_helper import (
    fetch_video_oembed_metadata,
    filter_transcript_by_timeline,
    get_youtube_transcript_with_timestamps,
    normalize_youtube_url,
)
from rag.isolated_engine import build_isolated_vector_store

logger = logging.getLogger("notesgen.jobs")

ACTIVE_JOB_STATUSES = (
    "QUEUED",
    "VALIDATING",
    "ANALYZING_VIDEO",
    "CHECKING_EDUCATIONAL_CONTENT",
    "IDENTIFYING_CHAPTERS",
    "GENERATING_NOTES",
    "VALIDATING_OUTPUT",
    "BUILDING_RAG_INDEX",
)

_EXECUTOR = ThreadPoolExecutor(max_workers=2, thread_name_prefix="notesgen-worker")
_CANCEL_FLAGS: set[str] = set()
_CANCEL_LOCK = threading.Lock()


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def recover_stale_jobs() -> int:
    """Mark any active jobs left behind after an abrupt restart as FAILED safely."""
    placeholders = ",".join("?" for _ in ACTIVE_JOB_STATUSES)
    now = _utc_now()
    conn = get_db()
    with conn:
        cur = conn.execute(
            f"""
            UPDATE generation_jobs
            SET status = 'FAILED',
                error_message = 'Generation was interrupted by a server restart. Please try again.',
                updated_at = ?
            WHERE status IN ({placeholders})
            """,
            (now, *ACTIVE_JOB_STATUSES),
        )
        count = cur.rowcount
    conn.close()
    return count


def get_job(job_id: str, user_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
    conn = get_db()
    cursor = conn.cursor()
    if user_id:
        cursor.execute("SELECT * FROM generation_jobs WHERE id = ? AND user_id = ?", (job_id, user_id))
    else:
        cursor.execute("SELECT * FROM generation_jobs WHERE id = ?", (job_id,))
    row = cursor.fetchone()
    conn.close()
    if not row:
        return None
    d = dict(row)
    d["force_regenerate"] = bool(d.get("force_regenerate"))
    for jf, key in (("partial_result_json", "partial_result"), ("metadata_json", "metadata")):
        raw = d.pop(jf, None)
        try:
            d[key] = json.loads(raw) if raw else None
        except Exception:
            d[key] = None
    return d


def list_user_jobs(user_id: str, limit: int = 20) -> List[Dict[str, Any]]:
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT id, user_id, status, source_type, source_input, normalized_video_id,
               language, note_style, current_step, total_chapters, completed_chapters,
               chat_id, error_message, metadata_json, created_at, updated_at
        FROM generation_jobs
        WHERE user_id = ?
        ORDER BY created_at DESC
        LIMIT ?
        """,
        (user_id, limit),
    )
    rows = []
    for r in cursor.fetchall():
        d = dict(r)
        raw_meta = d.pop("metadata_json", None)
        try:
            d["metadata"] = json.loads(raw_meta) if raw_meta else None
        except Exception:
            d["metadata"] = None
        rows.append(d)
    conn.close()
    return rows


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
    conn = get_db()
    with conn:
        conn.execute(f"UPDATE generation_jobs SET {', '.join(fields)} WHERE id = ?", tuple(params))
    conn.close()


def _is_job_cancelled(job_id: str) -> bool:
    with _CANCEL_LOCK:
        if job_id in _CANCEL_FLAGS:
            return True
    job = get_job(job_id)
    return bool(job and job.get("status") == "CANCELLED")


def cancel_job(job_id: str, user_id: str) -> Optional[Dict[str, Any]]:
    job = get_job(job_id, user_id=user_id)
    if not job:
        return None
    if job["status"] in {"COMPLETED", "FAILED", "CANCELLED"}:
        return job
    with _CANCEL_LOCK:
        _CANCEL_FLAGS.add(job_id)
    _update_job(job_id, status="CANCELLED", current_step="Cancelled by user")
    return get_job(job_id, user_id=user_id)


def _find_duplicate_active_job(
    user_id: str,
    normalized_video_id: Optional[str],
    source_input: str,
    language: str,
    note_style: str,
    timeline_mode: str,
    start_time: Optional[str],
    end_time: Optional[str],
) -> Optional[Dict[str, Any]]:
    placeholders = ",".join("?" for _ in ACTIVE_JOB_STATUSES)
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        f"""
        SELECT * FROM generation_jobs
        WHERE user_id = ?
          AND status IN ({placeholders})
          AND language = ?
          AND note_style = ?
          AND timeline_mode = ?
          AND COALESCE(start_time, '') = COALESCE(?, '')
          AND COALESCE(end_time, '') = COALESCE(?, '')
          AND (
              (normalized_video_id IS NOT NULL AND normalized_video_id = ?)
              OR source_input = ?
          )
        ORDER BY created_at DESC
        LIMIT 1
        """,
        (
            user_id,
            *ACTIVE_JOB_STATUSES,
            language,
            note_style,
            timeline_mode,
            start_time,
            end_time,
            normalized_video_id,
            source_input,
        ),
    )
    row = cursor.fetchone()
    conn.close()
    return get_job(row["id"], user_id=user_id) if row else None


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
) -> Dict[str, Any]:
    """Validate URL, check duplicate/quota, create persistent job, and launch worker."""
    norm = normalize_youtube_url(url)
    if norm.kind != "video" or not norm.video_id:
        raise ValueError("Please provide a valid YouTube video URL (use Playlist discovery for playlist links).")

    dup = _find_duplicate_active_job(
        user_id=user_id,
        normalized_video_id=norm.video_id,
        source_input=norm.canonical_url,
        language=language,
        note_style=note_style,
        timeline_mode=timeline_mode,
        start_time=start_time,
        end_time=end_time,
    )
    if dup:
        return dup

    allowed, quota_msg = check_user_generation_quota(user_id)
    if not allowed:
        raise QuotaExceededError(quota_msg or "Generation quota reached.")

    job_id = str(uuid.uuid4())
    now = _utc_now()
    conn = get_db()
    with conn:
        conn.execute(
            """
            INSERT INTO generation_jobs (
                id, user_id, status, source_type, source_input, normalized_video_id,
                language, note_style, timeline_mode, start_time, end_time,
                subject_hint, folder_id, force_regenerate, current_step,
                created_at, updated_at
            )
            VALUES (?, ?, 'QUEUED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Queued for processing', ?, ?)
            """,
            (
                job_id,
                user_id,
                source_type,
                norm.canonical_url,
                norm.video_id,
                language,
                note_style,
                timeline_mode,
                start_time,
                end_time,
                subject_hint,
                folder_id,
                1 if force_regenerate else 0,
                now,
                now,
            ),
        )
    conn.close()

    if run_async:
        _EXECUTOR.submit(_execute_youtube_job, job_id)
    else:
        _execute_youtube_job(job_id)

    return get_job(job_id, user_id=user_id) or {"id": job_id, "status": "QUEUED"}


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
    allowed, quota_msg = check_user_generation_quota(user_id)
    if not allowed:
        if os.path.exists(temp_file_path):
            try:
                os.remove(temp_file_path)
            except Exception:
                pass
        raise QuotaExceededError(quota_msg or "Generation quota reached.")

    job_id = str(uuid.uuid4())
    now = _utc_now()
    conn = get_db()
    with conn:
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
                json.dumps({"temp_file_path": temp_file_path, "filename": original_filename}),
                now,
                now,
            ),
        )
    conn.close()

    if run_async:
        _EXECUTOR.submit(_execute_upload_job, job_id, temp_file_path, original_filename)
    else:
        _execute_upload_job(job_id, temp_file_path, original_filename)

    return get_job(job_id, user_id=user_id) or {"id": job_id, "status": "QUEUED"}


def _save_completed_lecture(
    user_id: str,
    doc: LectureDocument,
    note_style: str,
    folder_id: Optional[str],
    eval_report: Dict[str, Any],
) -> Dict[str, Any]:
    markdown_notes = render_lecture_document_to_markdown(doc)
    chat = create_chat(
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
    build_isolated_vector_store(
        chat_id=chat["id"],
        transcript=doc.evidenceTranscript,
        structured_doc=doc,
        user_id=user_id,
    )
    return chat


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

        # 1. VALIDATING & METADATA CACHE
        _update_job(job_id, status="VALIDATING", current_step="Validating YouTube video")
        meta_key = build_cache_key("metadata", video_id)
        video_meta = None if force_regenerate else get_cached_payload(meta_key)
        if not video_meta:
            video_meta = fetch_video_oembed_metadata(canonical_url)
            if video_meta:
                set_cached_payload(meta_key, "metadata", video_id, video_meta, ttl_days=7)

        if video_meta and video_meta.get("public") is False:
            raise ValueError(
                "This YouTube video appears private, deleted, or unavailable. Only public YouTube lectures are supported."
            )

        _update_job(job_id, metadata=video_meta or {"title": canonical_url})

        # 2. CHECK STRUCTURED NOTES CACHE FIRST (avoids all redundant AI calls)
        notes_key = build_cache_key(
            "notes",
            video_id,
            timeline_start=start_time if timeline_mode == "custom" else None,
            timeline_end=end_time if timeline_mode == "custom" else None,
            language=language,
            note_format=note_style,
        )
        if not force_regenerate:
            cached_doc_dict = get_cached_payload(notes_key)
            if cached_doc_dict:
                _update_job(job_id, status="BUILDING_RAG_INDEX", current_step="Preparing cached lecture workspace")
                doc = LectureDocument.model_validate(cached_doc_dict)
                if subject_hint:
                    doc.subject = subject_hint
                eval_report = evaluate_lecture_document(doc)
                chat = _save_completed_lecture(user_id, doc, note_style, folder_id, eval_report)
                record_usage(user_id, "generation_cache_hit", provider="cache", model="cache")
                _update_job(
                    job_id,
                    status="COMPLETED",
                    current_step="Loaded from verified lecture cache",
                    total_chapters=len(doc.chapters),
                    completed_chapters=len(doc.chapters),
                    chat_id=chat["id"],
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
        cached_evidence = None if force_regenerate else get_cached_payload(evidence_key)

        evidence_text = ""
        ingestion_method = "gemini_video"
        detected_title = (video_meta or {}).get("title")
        detected_channel = (video_meta or {}).get("channel")
        duration_sec = None
        gemini_is_edu = None
        gemini_edu_reason = None
        timeline_limited = False
        timeline_note = None

        if cached_evidence:
            evidence_text = cached_evidence.get("evidence_text", "")
            ingestion_method = cached_evidence.get("ingestion_method", "gemini_video")
            detected_title = cached_evidence.get("title") or detected_title
            duration_sec = cached_evidence.get("duration_seconds")
            gemini_is_edu = cached_evidence.get("is_educational")
            gemini_edu_reason = cached_evidence.get("educational_reason")
            subject_hint = subject_hint or cached_evidence.get("subject")
        else:
            gemini_error_msg: Optional[str] = None
            if settings.has_gemini():
                try:
                    extracted = analyze_youtube_video_with_gemini(
                        canonical_url=canonical_url,
                        start_time=start_time if timeline_mode == "custom" else None,
                        end_time=end_time if timeline_mode == "custom" else None,
                        job_id=job_id,
                    )
                    duration_sec = extracted.estimatedDurationSeconds
                    if duration_sec and duration_sec > settings.max_video_duration_minutes * 60:
                        raise ValueError(
                            f"Video duration (~{duration_sec // 60} min) exceeds the configured "
                            f"{settings.max_video_duration_minutes}-minute limit. Select a shorter custom timeline range."
                        )
                    evidence_text = format_video_evidence_as_transcript(extracted)
                    detected_title = extracted.videoTitle or detected_title
                    gemini_is_edu = extracted.isEducational
                    gemini_edu_reason = extracted.educationalReason
                    if not subject_hint and extracted.detectedSubject:
                        subject_hint = extracted.detectedSubject
                    ingestion_method = "gemini_video"
                except GeminiVideoUnavailableError as g_err:
                    gemini_error_msg = str(g_err)
                    logger.info("Gemini video understanding unavailable (%s); trying authorized transcript fallback.", g_err)

            if not evidence_text:
                _update_job(job_id, current_step="Checking authorized lecture transcript fallback")
                transcript = get_youtube_transcript_with_timestamps(canonical_url)
                if transcript:
                    if timeline_mode == "custom" and (start_time or end_time):
                        sliced = filter_transcript_by_timeline(transcript, start_time, end_time)
                        if not sliced.strip():
                            timeline_limited = True
                            timeline_note = "Requested timeline contained no caption lines; processed full transcript."
                        else:
                            transcript = sliced
                    evidence_text = transcript
                    ingestion_method = "youtube_transcript"
                else:
                    raise ValueError(
                        gemini_error_msg
                        or "Could not analyze this YouTube video directly and no authorized captions are available. "
                        "If this is a private, restricted, or captionless video, please upload the audio/video file directly in the Upload tab."
                    )

            set_cached_payload(
                evidence_key,
                "evidence",
                video_id,
                {
                    "evidence_text": evidence_text,
                    "ingestion_method": ingestion_method,
                    "title": detected_title,
                    "duration_seconds": duration_sec,
                    "is_educational": gemini_is_edu,
                    "educational_reason": gemini_edu_reason,
                    "subject": subject_hint,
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

        # 5. IDENTIFYING_CHAPTERS & GENERATING_NOTES
        _update_job(job_id, status="IDENTIFYING_CHAPTERS", current_step="Identifying subject and topic chapters")

        source_meta = SourceMetadata(
            type="playlist_item" if job["source_type"] == "playlist_item" else "youtube",
            videoId=video_id,
            url=canonical_url,
            title=detected_title,
            channel=detected_channel,
            durationSeconds=duration_sec,
            ingestionMethod=ingestion_method,  # type: ignore[arg-type]
            timelineLimited=timeline_limited,
            timelineNote=timeline_note,
        )

        partial_chapters: List[Dict[str, Any]] = []

        def _on_outline(outline):
            _update_job(
                job_id,
                status="GENERATING_NOTES",
                current_step=f"Identified {len(outline.chapters)} chapters. Generating chapter 1 of {len(outline.chapters)}...",
                total_chapters=len(outline.chapters),
                completed_chapters=0,
                metadata={
                    **(video_meta or {}),
                    "title": outline.title,
                    "subject": subject_hint or outline.subject,
                    "ingestion_method": ingestion_method,
                },
            )

        def _on_chapter(ch: Chapter, done_count: int, total_count: int):
            partial_chapters.append(ch.model_dump())
            _update_job(
                job_id,
                status="GENERATING_NOTES",
                current_step=f"Generating chapter {min(done_count + 1, total_count)} of {total_count}"
                if done_count < total_count
                else "All chapters drafted",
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
            on_outline_ready=_on_outline,
            on_chapter_ready=_on_chapter,
            is_cancelled=lambda: _is_job_cancelled(job_id),
        )

        if _is_job_cancelled(job_id):
            return

        if not doc.chapters:
            raise ValueError("No study chapters could be generated from this lecture.")

        # 6. VALIDATING_OUTPUT
        _update_job(job_id, status="VALIDATING_OUTPUT", current_step="Checking note accuracy and structure")
        eval_report = evaluate_lecture_document(doc)

        # Cache full structured document for public YouTube videos
        set_cached_payload(notes_key, "notes", video_id, doc.model_dump(), ttl_days=14)

        # 7. BUILDING_RAG_INDEX & SAVE
        _update_job(job_id, status="BUILDING_RAG_INDEX", current_step="Preparing study workspace and doubt tutor")
        chat = _save_completed_lecture(user_id, doc, note_style, folder_id, eval_report)
        record_usage(
            user_id,
            "generation",
            duration_seconds=duration_sec or 0,
            provider=ingestion_method,
            model=settings.gemini_model if settings.has_gemini() else settings.groq_model,
        )
        _update_job(
            job_id,
            status="COMPLETED",
            current_step="Notes ready",
            total_chapters=len(doc.chapters),
            completed_chapters=len(doc.chapters),
            chat_id=chat["id"],
        )
    except Exception as exc:
        logger.exception("Job %s failed", job_id)
        if not _is_job_cancelled(job_id):
            _update_job(job_id, status="FAILED", current_step="Failed", error_message=str(exc))
    finally:
        with _CANCEL_LOCK:
            _CANCEL_FLAGS.discard(job_id)


def _execute_upload_job(job_id: str, temp_file_path: str, original_filename: str) -> None:
    job = get_job(job_id)
    if not job:
        return
    settings = get_settings()
    user_id = job["user_id"]
    language = job["language"]
    note_style = job["note_style"]
    subject_hint = job.get("subject_hint")
    folder_id = job.get("folder_id")
    chunks: List[str] = []

    try:
        if _is_job_cancelled(job_id):
            return
        _update_job(job_id, status="VALIDATING", current_step="Validating uploaded media file")
        _update_job(job_id, status="ANALYZING_VIDEO", current_step="Transcribing uploaded audio via Groq Whisper")
        chunks = process_uploaded_media(temp_file_path)
        transcript = transcribe_all(chunks, language=language, auto_cleanup=True)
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
        partial_chapters: List[Dict[str, Any]] = []

        def _on_outline(outline):
            _update_job(
                job_id,
                status="GENERATING_NOTES",
                current_step=f"Identified {len(outline.chapters)} chapters. Generating chapter 1 of {len(outline.chapters)}...",
                total_chapters=len(outline.chapters),
                completed_chapters=0,
                metadata={"title": outline.title, "subject": subject_hint or outline.subject},
            )

        def _on_chapter(ch: Chapter, done_count: int, total_count: int):
            partial_chapters.append(ch.model_dump())
            _update_job(
                job_id,
                status="GENERATING_NOTES",
                current_step=f"Generating chapter {min(done_count + 1, total_count)} of {total_count}",
                total_chapters=total_count,
                completed_chapters=done_count,
                partial_result={"chapters": partial_chapters},
            )

        doc = generate_structured_lecture(
            evidence_text=transcript,
            language=language,
            note_style=note_style,
            source_meta=source_meta,
            subject_hint=subject_hint,
            job_id=job_id,
            on_outline_ready=_on_outline,
            on_chapter_ready=_on_chapter,
            is_cancelled=lambda: _is_job_cancelled(job_id),
        )
        if _is_job_cancelled(job_id):
            return

        _update_job(job_id, status="VALIDATING_OUTPUT", current_step="Checking note accuracy and structure")
        eval_report = evaluate_lecture_document(doc)

        _update_job(job_id, status="BUILDING_RAG_INDEX", current_step="Preparing study workspace")
        chat = _save_completed_lecture(user_id, doc, note_style, folder_id, eval_report)
        record_usage(user_id, "generation", provider="groq_whisper", model=settings.groq_model)
        _update_job(
            job_id,
            status="COMPLETED",
            current_step="Notes ready",
            total_chapters=len(doc.chapters),
            completed_chapters=len(doc.chapters),
            chat_id=chat["id"],
        )
    except Exception as exc:
        logger.exception("Upload job %s failed", job_id)
        if not _is_job_cancelled(job_id):
            _update_job(job_id, status="FAILED", current_step="Failed", error_message=str(exc))
    finally:
        cleanup_audio_files(chunks)
        if os.path.exists(temp_file_path):
            try:
                os.remove(temp_file_path)
            except Exception:
                pass
        cleanup_downloads_dir()
        with _CANCEL_LOCK:
            _CANCEL_FLAGS.discard(job_id)
