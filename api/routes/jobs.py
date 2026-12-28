"""Playlist discovery, persistent generation job routes, SSE streaming, and legacy sync wrappers."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import tempfile
from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool

from api.dependencies import get_current_user
from api.schemas import GenerateNotesRequest, PlaylistDiscoverRequest, PlaylistQueueRequest, VideoInspectRequest
from core.ai.live_notes import get_draft
from core.ai.provider_router import redact_secrets
from core.config import get_settings
from core.db import get_chat
from core.jobs.manager import (
    cancel_job,
    enqueue_upload_job,
    enqueue_youtube_job,
    get_job,
    get_job_status,
    list_user_jobs,
    resume_job,
)
from core.media.audio_processor import cleanup_upload, get_downloads_dir, validate_uploaded_media_filename
from core.media.youtube_helper import discover_playlist_videos, fetch_video_oembed_metadata, normalize_youtube_url
from core.security.rate_limiter import QuotaExceededError

logger = logging.getLogger("notesgen.api.jobs")
router = APIRouter(tags=["jobs"])


async def _store_upload(file: UploadFile, ext: str, max_mb: int) -> str:
    limit = max_mb * 1024 * 1024
    directory = await run_in_threadpool(tempfile.mkdtemp, prefix="job-", dir=get_downloads_dir())
    path = str(Path(directory) / ("source" + ext))
    target = await run_in_threadpool(open, path, "xb")
    try:
        size = 0
        while block := await file.read(1024 * 1024):
            size += len(block)
            if size > limit:
                raise HTTPException(status_code=413, detail=f"Upload exceeds {max_mb} MB.")
            await run_in_threadpool(target.write, block)
        if not size:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")
        return path
    except BaseException:
        await run_in_threadpool(target.close)
        await run_in_threadpool(cleanup_upload, path)
        raise
    finally:
        if not target.closed:
            await run_in_threadpool(target.close)


def _enqueue_youtube_or_raise(user_id: str, req: GenerateNotesRequest, run_async: bool) -> Dict[str, Any]:
    try:
        return enqueue_youtube_job(
            user_id=user_id,
            url=req.url,
            language=req.language,
            note_style=req.style,
            timeline_mode=req.timeline_mode,
            start_time=req.start_time,
            end_time=req.end_time,
            subject_hint=req.subject_hint,
            folder_id=req.folder_id,
            force_regenerate=req.force_regenerate,
            run_async=run_async,
        )
    except QuotaExceededError as exc:
        raise HTTPException(status_code=429, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


async def _enqueue_upload_or_raise(
    file: UploadFile,
    language: str,
    style: str,
    subject_hint: Optional[str],
    folder_id: Optional[str],
    user_id: str,
    run_async: bool,
) -> Dict[str, Any]:
    s = get_settings()
    try:
        ext = validate_uploaded_media_filename(file.filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    temp_path = await _store_upload(file, ext, s.max_upload_mb)
    try:
        return await run_in_threadpool(
            enqueue_upload_job,
            user_id=user_id,
            temp_file_path=temp_path,
            original_filename=os.path.basename(file.filename or f"upload{ext}"),
            language=language,
            note_style=style,
            subject_hint=subject_hint,
            folder_id=folder_id,
            run_async=run_async,
        )
    except QuotaExceededError as exc:
        await run_in_threadpool(cleanup_upload, temp_path)
        raise HTTPException(status_code=429, detail=str(exc))
    except Exception:
        await run_in_threadpool(cleanup_upload, temp_path)
        raise


@router.post("/api/videos/inspect")
def api_inspect_video(
    req: VideoInspectRequest,
    _current_user: Dict[str, Any] = Depends(get_current_user),
):
    """Fetch public YouTube metadata (title, channel, duration) without invoking any LLM."""
    try:
        norm = normalize_youtube_url(req.url)
        if norm.kind != "video" or not norm.video_id:
            raise ValueError("Please provide a valid YouTube video URL.")
        meta = fetch_video_oembed_metadata(norm.canonical_url)
        return {
            "video_id": norm.video_id,
            "canonical_url": norm.canonical_url,
            "title": meta.get("title"),
            "channel": meta.get("channel"),
            "duration_seconds": meta.get("duration_seconds"),
            "thumbnail_url": meta.get("thumbnail_url"),
            "public": meta.get("public", True),
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.warning("Video inspect error: %s", redact_secrets(str(exc)))
        raise HTTPException(status_code=400, detail="Unable to load video metadata.")


@router.post("/api/playlists/discover")
def api_discover_playlist(
    req: PlaylistDiscoverRequest,
    _current_user: Dict[str, Any] = Depends(get_current_user),
):
    try:
        return discover_playlist_videos(req.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.warning("Playlist discovery error: %s", redact_secrets(str(exc)))
        raise HTTPException(status_code=400, detail="Unable to load playlist metadata. Ensure the playlist is public.")


@router.post("/api/jobs/youtube")
def api_create_youtube_job(
    req: GenerateNotesRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    return _enqueue_youtube_or_raise(current_user["id"], req, run_async=True)


@router.post("/api/jobs/playlist-queue")
def api_queue_playlist_lectures(
    req: PlaylistQueueRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """Queue selected lectures safely up to remaining user quota."""
    if not req.urls:
        raise HTTPException(status_code=400, detail="Select at least one lecture from the playlist.")
    try:
        return enqueue_youtube_job(
            user_id=current_user["id"],
            url=req.urls[0],
            playlist_urls=req.urls,
            language=req.language,
            note_style=req.style,
            subject_hint=req.subject_hint,
            folder_id=req.folder_id,
            source_type="playlist_item",
        )
    except QuotaExceededError as exc:
        raise HTTPException(status_code=429, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/api/jobs/{job_id}/resume")
def api_resume_job(job_id: str, current_user: Dict[str, Any] = Depends(get_current_user)):
    try:
        return resume_job(job_id, current_user["id"])
    except QuotaExceededError as exc:
        raise HTTPException(status_code=429, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))


@router.post("/api/jobs/upload")
async def api_create_upload_job(
    file: UploadFile = File(...),
    language: str = Form("english"),
    style: str = Form("detailed"),
    subject_hint: Optional[str] = Form(None),
    folder_id: Optional[str] = Form(None),
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    return await _enqueue_upload_or_raise(file, language, style, subject_hint, folder_id, current_user["id"], True)


@router.get("/api/jobs")
def api_list_jobs(current_user: Dict[str, Any] = Depends(get_current_user)):
    return list_user_jobs(current_user["id"])


@router.get("/api/jobs/{job_id}")
def api_get_job(job_id: str, current_user: Dict[str, Any] = Depends(get_current_user)):
    job = get_job(job_id, user_id=current_user["id"])
    if not job:
        raise HTTPException(status_code=404, detail="Generation job not found.")
    return job


@router.post("/api/jobs/{job_id}/cancel")
def api_cancel_job(job_id: str, current_user: Dict[str, Any] = Depends(get_current_user)):
    job = cancel_job(job_id, user_id=current_user["id"])
    if not job:
        raise HTTPException(status_code=404, detail="Generation job not found.")
    return job


@router.get("/api/jobs/{job_id}/stream")
async def api_stream_job(
    job_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """Stream job updates using the same authenticated session as the workspace."""
    user_id = current_user["id"]
    if not await run_in_threadpool(get_job_status, job_id, user_id):
        raise HTTPException(status_code=404, detail="Generation job not found.")

    async def event_generator():
        last_fingerprint = ""
        last_draft = None
        while True:
            status_row = await run_in_threadpool(get_job_status, job_id, user_id)
            if not status_row:
                break
            fingerprint = (
                f"{status_row['status']}|{status_row.get('completed_chapters')}|"
                f"{status_row.get('current_step')}|{status_row.get('chat_id')}"
            )
            if fingerprint != last_fingerprint:
                current = await run_in_threadpool(get_job, job_id, user_id)
                if not current:
                    break
                last_fingerprint = fingerprint
                yield f"data: {json.dumps(current, ensure_ascii=False)}\n\n"
                if current["status"] in {"COMPLETED", "FAILED", "CANCELLED", "PARTIALLY_COMPLETED"}:
                    break
            for _ in range(5):
                draft = get_draft(job_id)
                if draft != last_draft:
                    last_draft = draft
                    yield "data: " + json.dumps({"event": "draft", "draft": draft}, ensure_ascii=False) + "\n\n"
                await asyncio.sleep(0.12)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )


# Synchronous backward-compatible generation endpoints


@router.post("/api/generate-notes")
def api_generate_notes(
    req: GenerateNotesRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    job = _enqueue_youtube_or_raise(current_user["id"], req, run_async=False)
    if job.get("status") != "COMPLETED" or not job.get("chat_id"):
        raise HTTPException(status_code=400, detail=job.get("error_message") or "Failed to generate notes.")
    return get_chat(job["chat_id"], user_id=current_user["id"])


@router.post("/api/generate-from-file")
async def api_generate_from_file(
    file: UploadFile = File(...),
    language: str = Form("english"),
    style: str = Form("detailed"),
    subject_hint: Optional[str] = Form(None),
    folder_id: Optional[str] = Form(None),
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    job = await _enqueue_upload_or_raise(file, language, style, subject_hint, folder_id, current_user["id"], False)
    if job.get("status") != "COMPLETED" or not job.get("chat_id"):
        raise HTTPException(status_code=400, detail=job.get("error_message") or "Failed to process uploaded file.")
    return await run_in_threadpool(get_chat, job["chat_id"], current_user["id"])
