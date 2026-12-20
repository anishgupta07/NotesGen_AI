"""FastAPI backend & SPA server for NotesGen AI 2.0 (server-managed credentials, zero BYOK)."""

from __future__ import annotations

import asyncio
import tempfile
from starlette.concurrency import run_in_threadpool, iterate_in_threadpool
from contextlib import asynccontextmanager
import json
import logging
import os
import re
import sys
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

sys.path.append(str(Path(__file__).resolve().parent))

from core import accounts
from core.auth import (
    auth_rate_limiter,
    create_access_token,
    decode_access_token,
)
from core.audio_processor import cleanup_upload, get_downloads_dir, validate_uploaded_media_filename
from core.config import get_settings
from core.live_notes import get_draft
from core.db import (
    add_message,
    create_bookmark,
    create_folder,
    delete_bookmark,
    delete_chat,
    delete_folder,
    get_all_chats,
    get_chat,
    list_bookmarks,
    list_folders,
    list_personal_notes,
    list_practice_attempts,
    reserve_chat_usage,
    release_chat_usage,
    rename_folder,
    save_practice_attempt,
    save_note_diagram,
    save_concept_flow,
    update_chat_metadata,
    update_user_preferences,
    upsert_personal_note,
)
from core.job_manager import (
    cancel_job,
    enqueue_upload_job,
    enqueue_youtube_job,
    get_job,
    list_user_jobs,
    recover_stale_jobs,
    start_pending_jobs,
    resume_job,
)
from core.pdf_exporter import generate_lecture_pdf_bytes
from core.provider_router import get_langsmith_status, redact_secrets
from core.rate_limiter import QuotaExceededError, get_user_quota_summary
from core.youtube_helper import discover_playlist_videos, normalize_youtube_url
from rag.isolated_engine import query_isolated_rag, stream_isolated_rag

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("notesgen.server")

settings = get_settings()

@asynccontextmanager
async def lifespan(_app: FastAPI):
    await run_in_threadpool(accounts.initialize)
    recovered = recover_stale_jobs()
    start_pending_jobs()
    if recovered:
        logger.info("Recovered %d interrupted generation job(s) from previous run.", recovered)
    yield


app = FastAPI(
    title="NotesGen AI 2.0",
    description="Multimodal AI learning platform with structured notes, revision, practice, and topic-isolated RAG",
    version=settings.app_version,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    request_id = (request.headers.get("X-Request-ID") or "").strip()[:32] or uuid.uuid4().hex[:12]
    request.state.request_id = request_id
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline'; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src 'self' https://fonts.gstatic.com data:; "
        "img-src 'self' data: https://i.ytimg.com https://*.ytimg.com https://upload.wikimedia.org; "
        "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com; "
        "connect-src 'self' https://commons.wikimedia.org;"
    )
    return response


# ─── Pydantic Schemas ───────────────────────────────────────────────────────────


class RegisterRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=6, max_length=256)


class LoginRequest(BaseModel):
    email: str
    password: str


class UpdatePreferencesRequest(BaseModel):
    theme_preference: Optional[str] = None
    notes_font_preference: Optional[str] = None


class PlaylistDiscoverRequest(BaseModel):
    url: str


class GenerateNotesRequest(BaseModel):
    url: str
    language: str = "english"
    style: str = "detailed"
    timeline_mode: str = "full"
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    subject_hint: Optional[str] = None
    folder_id: Optional[str] = None
    force_regenerate: bool = False


class PlaylistQueueRequest(BaseModel):
    urls: List[str]
    language: str = "english"
    style: str = "detailed"
    subject_hint: Optional[str] = None
    folder_id: Optional[str] = None


class UpdateChatRequest(BaseModel):
    title: Optional[str] = None
    subject: Optional[str] = None
    folder_id: Optional[str] = None
    last_chapter_id: Optional[str] = None
    progress: Optional[Dict[str, Any]] = None


class FolderRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    subject: Optional[str] = None


class BookmarkRequest(BaseModel):
    chat_id: str
    chapter_id: Optional[str] = None
    concept_id: Optional[str] = None
    title: str = Field(min_length=1, max_length=160)
    note: Optional[str] = None
    timestamp_sec: Optional[int] = None


class PersonalNoteRequest(BaseModel):
    chapter_id: str = "general"
    content: str = ""


class PracticeAttemptRequest(BaseModel):
    question_id: str
    concept_id: Optional[str] = None
    selected_answer: Optional[str] = None
    is_correct: bool = False
    needs_revision: bool = False


class ChatMessageRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)


# ─── Auth Helpers ───────────────────────────────────────────────────────────────


def _client_rate_key(request: Request, suffix: str) -> str:
    ip = request.client.host if request.client else "unknown"
    return f"{ip}:{suffix}"


def _enforce_auth_rate_limit(request: Request, scope: str) -> None:
    limit = get_settings().auth_rate_limit_per_minute
    if not auth_rate_limiter.allow(_client_rate_key(request, scope), limit=limit):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many authentication attempts. Please wait a minute and try again.",
        )


def _public_user_payload(user: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": user["id"],
        "name": user["name"],
        "email": user["email"],
        "theme_preference": user.get("theme_preference") or "light",
        "notes_font_preference": user.get("notes_font_preference") or "standard",
    }


def get_current_user(authorization: Optional[str] = Header(None)) -> Dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please sign in.",
        )
    token = authorization.split(" ", 1)[1].strip()
    payload = decode_access_token(token)
    if not payload or "user_id" not in payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired or invalid token. Please sign in again.",
        )
    user = accounts.session_user(payload["user_id"])
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your account record is missing from this server. Check the deployment storage before creating another account.",
        )
    return user


# ─── Auth Endpoints ─────────────────────────────────────────────────────────────


@app.exception_handler(accounts.AccountUnavailable)
async def account_unavailable(request: Request, exc: accounts.AccountUnavailable):
    return JSONResponse(status_code=503, content={"detail": "Account storage is temporarily unavailable. Retry later."})


@app.post("/api/auth/register")
def register(req: RegisterRequest, request: Request):
    _enforce_auth_rate_limit(request, "register")
    email_clean = req.email.strip().lower()
    if "@" not in email_clean or "." not in email_clean.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    try:
        user = accounts.register(req.name, email_clean, req.password)
    except accounts.ExistingAccount:
        raise HTTPException(status_code=409, detail="An account with this email already exists. Please log in.")
    token = create_access_token(user_id=user["id"], email=user["email"], name=user["name"])
    return {"token": token, "user": _public_user_payload(user)}


@app.post("/api/auth/login")
def login(req: LoginRequest, request: Request):
    _enforce_auth_rate_limit(request, "login")
    email_clean = req.email.strip().lower()
    user = accounts.login(email_clean, req.password)
    if not user:
        raise HTTPException(status_code=401, detail="Incorrect email or password. Please try again.")

    token = create_access_token(user_id=user["id"], email=user["email"], name=user["name"])
    return {"token": token, "user": _public_user_payload(user)}


@app.get("/api/auth/me")
def get_current_user_profile(current_user: Dict[str, Any] = Depends(get_current_user)):
    s = get_settings()
    return {
        **_public_user_payload(current_user),
        "capabilities": s.public_capabilities(),
        "quota": get_user_quota_summary(current_user["id"]),
        "langsmith_status": get_langsmith_status(),
    }


@app.put("/api/auth/preferences")
def update_preferences(req: UpdatePreferencesRequest, current_user: Dict[str, Any] = Depends(get_current_user)):
    updated = update_user_preferences(
        current_user["id"],
        theme_preference=req.theme_preference,
        notes_font_preference=req.notes_font_preference,
    )
    return _public_user_payload(updated)


# ─── Health & Quota ─────────────────────────────────────────────────────────────


@app.get("/api/health")
def health_check():
    s = get_settings()
    return {
        "status": "ok",
        "app": s.app_name,
        "version": s.app_version,
        "capabilities": s.public_capabilities(),
    }


@app.get("/api/quota")
def get_quota(current_user: Dict[str, Any] = Depends(get_current_user)):
    return get_user_quota_summary(current_user["id"])


# ─── Playlists ──────────────────────────────────────────────────────────────────


@app.post("/api/playlists/discover")
def api_discover_playlist(req: PlaylistDiscoverRequest, current_user: Dict[str, Any] = Depends(get_current_user)):
    _ = current_user
    try:
        return discover_playlist_videos(req.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.warning("Playlist discovery error: %s", redact_secrets(str(exc)))
        raise HTTPException(status_code=400, detail="Unable to load playlist metadata. Ensure the playlist is public.")


# ─── Persistent Generation Jobs ─────────────────────────────────────────────────


@app.post("/api/jobs/youtube")
def api_create_youtube_job(req: GenerateNotesRequest, current_user: Dict[str, Any] = Depends(get_current_user)):
    try:
        job = enqueue_youtube_job(
            user_id=current_user["id"],
            url=req.url,
            language=req.language,
            note_style=req.style,
            timeline_mode=req.timeline_mode,
            start_time=req.start_time,
            end_time=req.end_time,
            subject_hint=req.subject_hint,
            folder_id=req.folder_id,
            force_regenerate=req.force_regenerate,
            run_async=True,
        )
        return job
    except QuotaExceededError as exc:
        raise HTTPException(status_code=429, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/jobs/playlist-queue")
def api_queue_playlist_lectures(req: PlaylistQueueRequest, current_user: Dict[str, Any] = Depends(get_current_user)):
    """Queue selected lectures safely up to remaining user quota (never launches huge playlists at once)."""
    if not req.urls:
        raise HTTPException(status_code=400, detail="Select at least one lecture from the playlist.")
    try:
        return enqueue_youtube_job(
            user_id=current_user["id"], url=req.urls[0], playlist_urls=req.urls,
            language=req.language, note_style=req.style, subject_hint=req.subject_hint,
            folder_id=req.folder_id, source_type="playlist_item",
        )
    except QuotaExceededError as exc:
        raise HTTPException(status_code=429, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/jobs/{job_id}/resume")
def api_resume_job(job_id: str, current_user: Dict[str, Any] = Depends(get_current_user)):
    try:
        return resume_job(job_id, current_user["id"])
    except QuotaExceededError as exc:
        raise HTTPException(status_code=429, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))


async def _store_upload(file: UploadFile, ext: str, max_mb: int) -> str:
    limit = max_mb * 1024 * 1024
    directory = tempfile.mkdtemp(prefix="job-", dir=get_downloads_dir())
    path = str(Path(directory) / ("source" + ext))
    try:
        size = 0
        with open(path, "xb") as target:
            while block := await file.read(1024 * 1024):
                size += len(block)
                if size > limit:
                    raise HTTPException(status_code=413, detail=f"Upload exceeds {max_mb} MB.")
                await run_in_threadpool(target.write, block)
        if not size:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")
        return path
    except BaseException:
        cleanup_upload(path)
        raise


@app.post("/api/jobs/upload")
async def api_create_upload_job(
    file: UploadFile = File(...),
    language: str = Form("english"),
    style: str = Form("detailed"),
    subject_hint: Optional[str] = Form(None),
    folder_id: Optional[str] = Form(None),
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    s = get_settings()
    try:
        ext = validate_uploaded_media_filename(file.filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    max_bytes = s.max_upload_mb * 1024 * 1024
    temp_path = await _store_upload(file, ext, s.max_upload_mb)

    try:
        return await run_in_threadpool(enqueue_upload_job,
            user_id=current_user["id"],
            temp_file_path=temp_path,
            original_filename=os.path.basename(file.filename or f"upload{ext}"),
            language=language,
            note_style=style,
            subject_hint=subject_hint,
            folder_id=folder_id,
            run_async=True,
        )
    except QuotaExceededError as exc:
        cleanup_upload(temp_path)
        raise HTTPException(status_code=429, detail=str(exc))
    except Exception:
        cleanup_upload(temp_path)
        raise


@app.get("/api/jobs")
def api_list_jobs(current_user: Dict[str, Any] = Depends(get_current_user)):
    return list_user_jobs(current_user["id"])


@app.get("/api/jobs/{job_id}")
def api_get_job(job_id: str, current_user: Dict[str, Any] = Depends(get_current_user)):
    job = get_job(job_id, user_id=current_user["id"])
    if not job:
        raise HTTPException(status_code=404, detail="Generation job not found.")
    return job


@app.post("/api/jobs/{job_id}/cancel")
def api_cancel_job(job_id: str, current_user: Dict[str, Any] = Depends(get_current_user)):
    job = cancel_job(job_id, user_id=current_user["id"])
    if not job:
        raise HTTPException(status_code=404, detail="Generation job not found.")
    return job


@app.get("/api/jobs/{job_id}/stream")
async def api_stream_job(
    job_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    """Stream job updates using the same authenticated session as the workspace."""
    user_id = current_user["id"]
    initial = get_job(job_id, user_id=user_id)
    if not initial:
        raise HTTPException(status_code=404, detail="Generation job not found.")

    async def event_generator():
        last_fingerprint = ""
        last_draft = None
        while True:
            current = await run_in_threadpool(get_job, job_id, user_id)
            if not current:
                break
            fingerprint = f"{current['status']}|{current.get('completed_chapters')}|{current.get('current_step')}|{current.get('chat_id')}"
            if fingerprint != last_fingerprint:
                last_fingerprint = fingerprint
                yield f"data: {json.dumps(current, ensure_ascii=False)}\n\n"
            if current["status"] in {"COMPLETED", "FAILED", "CANCELLED", "PARTIALLY_COMPLETED"}:
                break
            # Draft events carry only the current chapter, not the entire lecture.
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


# ─── Synchronous Backward-Compatible Generation Endpoints ──────────────────────


@app.post("/api/generate-notes")
def api_generate_notes(req: GenerateNotesRequest, current_user: Dict[str, Any] = Depends(get_current_user)):
    try:
        job = enqueue_youtube_job(
            user_id=current_user["id"],
            url=req.url,
            language=req.language,
            note_style=req.style,
            timeline_mode=req.timeline_mode,
            start_time=req.start_time,
            end_time=req.end_time,
            subject_hint=req.subject_hint,
            folder_id=req.folder_id,
            force_regenerate=req.force_regenerate,
            run_async=False,
        )
    except QuotaExceededError as exc:
        raise HTTPException(status_code=429, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if job.get("status") != "COMPLETED" or not job.get("chat_id"):
        raise HTTPException(status_code=400, detail=job.get("error_message") or "Failed to generate notes.")
    return get_chat(job["chat_id"], user_id=current_user["id"])


@app.post("/api/generate-from-file")
async def api_generate_from_file(
    file: UploadFile = File(...),
    language: str = Form("english"),
    style: str = Form("detailed"),
    subject_hint: Optional[str] = Form(None),
    folder_id: Optional[str] = Form(None),
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    s = get_settings()
    try:
        ext = validate_uploaded_media_filename(file.filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    temp_path = await _store_upload(file, ext, s.max_upload_mb)

    try:
        job = await run_in_threadpool(enqueue_upload_job,
            user_id=current_user["id"],
            temp_file_path=temp_path,
            original_filename=os.path.basename(file.filename or f"upload{ext}"),
            language=language,
            note_style=style,
            subject_hint=subject_hint,
            folder_id=folder_id,
            run_async=False,
        )
    except QuotaExceededError as exc:
        cleanup_upload(temp_path)
        raise HTTPException(status_code=429, detail=str(exc))
    except Exception:
        cleanup_upload(temp_path)
        raise

    if job.get("status") != "COMPLETED" or not job.get("chat_id"):
        raise HTTPException(status_code=400, detail=job.get("error_message") or "Failed to process uploaded file.")
    return get_chat(job["chat_id"], user_id=current_user["id"])


# ─── Library, Folders, Bookmarks, Personal Notes & Practice ────────────────────


@app.get("/api/chats")
def list_chats(q: Optional[str] = None, current_user: Dict[str, Any] = Depends(get_current_user)):
    return get_all_chats(user_id=current_user["id"], search=q)


@app.get("/api/chats/{chat_id}")
def api_get_chat(chat_id: str, current_user: Dict[str, Any] = Depends(get_current_user)):
    chat = get_chat(chat_id, user_id=current_user["id"])
    if not chat:
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")
    chat["bookmarks"] = list_bookmarks(current_user["id"], chat_id=chat_id)
    chat["personal_notes"] = list_personal_notes(current_user["id"], chat_id=chat_id)
    chat["practice_attempts"] = list_practice_attempts(current_user["id"], chat_id=chat_id)
    return chat


class FlowRequest(BaseModel):
    concept_id: str = Field(min_length=1, max_length=256)
    index: Optional[int] = Field(default=None, ge=0)


@app.post("/api/chats/{chat_id}/flow")
def create_flow(chat_id: str, req: FlowRequest, current_user: Dict[str, Any] = Depends(get_current_user)):
    from core.notes_generator import generate_concept_flow
    uid = current_user["id"]
    chat = get_chat(chat_id, user_id=uid)
    doc = (chat or {}).get("structured_notes") or {}
    concept = next((c for ch in doc.get("chapters", []) for c in ch.get("concepts", [])
                    if c.get("id") == req.concept_id), None)
    if not concept:
        raise HTTPException(404, "Concept unavailable.")
    indices = [i for i, b in enumerate(concept.get("blocks", [])) if b.get("flow")]
    if (req.index is None and indices) or (req.index is not None and req.index not in indices):
        raise HTTPException(409, "The notes changed. Refresh and try again.")
    reservation = reserve_chat_usage(uid)
    if not reservation:
        raise HTTPException(429, "Daily tutor limit reached.")
    try:
        flow = generate_concept_flow(concept, chat.get("language") or "english")
        block = dict(type="diagram", diagramType="flow", sourceType="ai_explanation", flow=flow.model_dump())
        blocks = save_concept_flow(chat_id, uid, req.concept_id, req.index, block)
        if blocks is None:
            raise HTTPException(409, "The notes changed. Refresh and try again.")
        return {"blocks": blocks}
    except HTTPException:
        release_chat_usage(reservation)
        raise
    except Exception as exc:
        release_chat_usage(reservation)
        raise HTTPException(502, "Could not draw a reliable flow for this concept. Your notes are unchanged.") from exc


class SavedDiagram(BaseModel):
    title: str = Field(min_length=1, max_length=400)
    image: str = Field(pattern=r"^https://upload\.wikimedia\.org/wikipedia/commons/", max_length=2048)
    source: str = Field(pattern=r"^https://commons\.wikimedia\.org/wiki/", max_length=2048)
    author: str = Field(max_length=2000)
    license: str = Field(max_length=400)


class DiagramSelection(BaseModel):
    concept_id: str = Field(min_length=1, max_length=256)
    diagram: Optional[SavedDiagram]


@app.put("/api/chats/{chat_id}/diagram")
def set_diagram(chat_id: str, req: DiagramSelection, current_user: Dict[str, Any] = Depends(get_current_user)):
    data = req.diagram.model_dump() if req.diagram else None
    if not save_note_diagram(chat_id, current_user["id"], req.concept_id, data):
        raise HTTPException(status_code=404, detail="Concept not found.")
    return {"success": True}


@app.patch("/api/chats/{chat_id}")
def api_update_chat(chat_id: str, req: UpdateChatRequest, current_user: Dict[str, Any] = Depends(get_current_user)):
    updated = update_chat_metadata(
        chat_id=chat_id,
        user_id=current_user["id"],
        title=req.title,
        subject=req.subject,
        folder_id=req.folder_id,
        last_chapter_id=req.last_chapter_id,
        progress=req.progress,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")
    return updated


@app.delete("/api/chats/{chat_id}")
def api_delete_chat(chat_id: str, current_user: Dict[str, Any] = Depends(get_current_user)):
    chat = get_chat(chat_id, user_id=current_user["id"])
    if not chat:
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")
    delete_chat(chat_id, user_id=current_user["id"])
    vec_file = get_settings().data_dir / "vector_db" / f"{re.sub(r'[^a-zA-Z0-9_]', '_', chat_id)}.json"
    if vec_file.exists():
        try:
            vec_file.unlink()
        except Exception:
            pass
    return {"success": True}


@app.get("/api/folders")
def api_list_folders(current_user: Dict[str, Any] = Depends(get_current_user)):
    return list_folders(current_user["id"])


@app.post("/api/folders")
def api_create_folder(req: FolderRequest, current_user: Dict[str, Any] = Depends(get_current_user)):
    return create_folder(current_user["id"], req.name, req.subject)


@app.patch("/api/folders/{folder_id}")
def api_rename_folder(folder_id: str, req: FolderRequest, current_user: Dict[str, Any] = Depends(get_current_user)):
    updated = rename_folder(folder_id, current_user["id"], req.name)
    if not updated:
        raise HTTPException(status_code=404, detail="Folder not found.")
    return updated


@app.delete("/api/folders/{folder_id}")
def api_delete_folder(folder_id: str, current_user: Dict[str, Any] = Depends(get_current_user)):
    if not delete_folder(folder_id, current_user["id"]):
        raise HTTPException(status_code=404, detail="Folder not found.")
    return {"success": True}


@app.get("/api/bookmarks")
def api_list_bookmarks(chat_id: Optional[str] = None, current_user: Dict[str, Any] = Depends(get_current_user)):
    return list_bookmarks(current_user["id"], chat_id=chat_id)


@app.post("/api/bookmarks")
def api_create_bookmark(req: BookmarkRequest, current_user: Dict[str, Any] = Depends(get_current_user)):
    chat = get_chat(req.chat_id, user_id=current_user["id"])
    if not chat:
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")
    return create_bookmark(
        user_id=current_user["id"],
        chat_id=req.chat_id,
        chapter_id=req.chapter_id,
        concept_id=req.concept_id,
        title=req.title,
        note=req.note,
        timestamp_sec=req.timestamp_sec,
    )


@app.delete("/api/bookmarks/{bookmark_id}")
def api_delete_bookmark(bookmark_id: str, current_user: Dict[str, Any] = Depends(get_current_user)):
    if not delete_bookmark(bookmark_id, current_user["id"]):
        raise HTTPException(status_code=404, detail="Bookmark not found.")
    return {"success": True}


@app.put("/api/chats/{chat_id}/personal-notes")
def api_save_personal_note(
    chat_id: str,
    req: PersonalNoteRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    chat = get_chat(chat_id, user_id=current_user["id"])
    if not chat:
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")
    return upsert_personal_note(current_user["id"], chat_id, req.chapter_id, req.content)


@app.post("/api/chats/{chat_id}/practice/attempt")
def api_save_practice_attempt(
    chat_id: str,
    req: PracticeAttemptRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    chat = get_chat(chat_id, user_id=current_user["id"])
    if not chat:
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")
    return save_practice_attempt(
        user_id=current_user["id"],
        chat_id=chat_id,
        question_id=req.question_id,
        concept_id=req.concept_id,
        selected_answer=req.selected_answer,
        is_correct=req.is_correct,
        needs_revision=req.needs_revision,
    )


@app.get("/api/practice/history")
def api_practice_history(current_user: Dict[str, Any] = Depends(get_current_user)):
    return list_practice_attempts(current_user["id"])


@app.post("/api/chats/{chat_id}/chat")
def api_ask_question(
    chat_id: str,
    req: ChatMessageRequest,
    request: Request,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    request_id = getattr(request.state, "request_id", uuid.uuid4().hex[:12])
    chat = get_chat(chat_id, user_id=current_user["id"])
    if not chat:
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")

    question = req.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    reservation = reserve_chat_usage(current_user["id"])
    if not reservation:
        raise HTTPException(status_code=429, detail="Daily doubt-tutor chat limit reached.")
    try:
        user_msg = add_message(chat_id, "user", question)
    except Exception:
        release_chat_usage(reservation)
        raise
    inputs = dict(
        chat_id=chat_id, question=question, video_title=chat["title"],
        language=chat.get("language", "english"), recent_history=chat.get("messages", []),
        user_id=current_user["id"],
        langsmith_extra={"metadata": {"request_id": request_id, "chat_id": chat_id},
                         "tags": ["doubt_tutor"]},
    )
    if "text/event-stream" in request.headers.get("accept", ""):
        def event(**payload):
            return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"

        async def stream_answer():
            saved = False
            try:
                yield event(type="start", user_message=user_msg)
                parts = []
                async for delta in iterate_in_threadpool(stream_isolated_rag(**inputs)):
                    parts.append(delta)
                    yield event(type="delta", text=delta)
                answer = "".join(parts).strip()
                if not answer:
                    raise ValueError("No answer received")
                reply = await run_in_threadpool(add_message, chat_id, "assistant", answer)
                saved = True
                yield event(type="done", user_message=user_msg, assistant_message=reply)
            except Exception:
                logger.warning("Tutor stream interrupted, request %s", request_id)
                yield event(type="error", message="Answer interrupted. Please try again.")
            finally:
                if not saved:
                    release_chat_usage(reservation)

        return StreamingResponse(stream_answer(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})
    try:
        answer = query_isolated_rag(**inputs)
    except Exception as exc:
        release_chat_usage(reservation)
        logger.error(
            "RAG chat failed request_id=%s chat_id=%s err=%s",
            request_id,
            chat_id,
            redact_secrets(str(exc)),
            exc_info=True,
        )
        answer = (
            f"Sorry, the doubt tutor is temporarily unavailable (ref: {request_id}). "
            "Please try again in a moment."
        )

    bot_msg = add_message(chat_id, "assistant", answer)
    return {"user_message": user_msg, "assistant_message": bot_msg, "trace_id": request_id}


@app.get("/api/chats/{chat_id}/export-pdf")
def api_export_pdf(
    chat_id: str,
    theme: str = "light",
    style: str = "standard",
    mode: str = "detailed",
    chapter_id: Optional[str] = None,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    chat = get_chat(chat_id, user_id=current_user["id"])
    if not chat:
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")
    pdf_bytes = generate_lecture_pdf_bytes(
        chat=chat,
        theme=theme if theme in {"light", "dark"} else "light",
        style_mode=style if style in {"standard", "handwritten"} else "standard",
        export_mode=mode if mode in {"detailed", "revision"} else "detailed",
        chapter_id=chapter_id,
    )
    safe_name = re.sub(r"[^a-zA-Z0-9_-]", "_", chat.get("title") or "NotesGen_Notes")[:60]
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}_{mode}.pdf"'},
    )


# ─── Static Files for Built React SPA ─────────────────────────────────────────
frontend_dist = Path(__file__).resolve().parent / "frontend" / "dist"
if frontend_dist.exists():
    if (frontend_dist / "assets").exists():
        app.mount("/assets", StaticFiles(directory=str(frontend_dist / "assets")), name="assets")

    @app.get("/{full_path:path}")
    async def serve_react_app(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Endpoint not found")
        file_path = (frontend_dist / full_path).resolve()
        if not file_path.is_relative_to(frontend_dist.resolve()):
            raise HTTPException(status_code=404, detail="File not found")
        if file_path.exists() and file_path.is_file():
            return FileResponse(file_path)
        return FileResponse(frontend_dist / "index.html")


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", 8000))
    uvicorn.run("server:app", host="0.0.0.0", port=port)
