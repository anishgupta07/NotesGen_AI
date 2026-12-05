"""FastAPI backend & SPA server for NotesGen AI 2.0 (server-managed credentials, zero BYOK)."""

from __future__ import annotations

import asyncio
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
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

sys.path.append(str(Path(__file__).resolve().parent))

from core.auth import (
    auth_rate_limiter,
    create_access_token,
    decode_access_token,
    hash_password,
    needs_password_rehash,
    verify_password,
)
from core.audio_processor import cleanup_downloads_dir, get_downloads_dir, validate_uploaded_media_filename
from core.config import get_settings
from core.db import (
    add_message,
    create_bookmark,
    create_folder,
    create_user,
    delete_bookmark,
    delete_chat,
    delete_folder,
    get_all_chats,
    get_chat,
    get_user_by_email,
    get_user_by_id,
    list_bookmarks,
    list_folders,
    list_personal_notes,
    list_practice_attempts,
    record_usage,
    rename_folder,
    save_practice_attempt,
    update_chat_metadata,
    update_user_password_hash,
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
)
from core.pdf_exporter import generate_lecture_pdf_bytes
from core.provider_router import get_langsmith_status, redact_secrets
from core.rate_limiter import QuotaExceededError, check_user_chat_quota, get_user_quota_summary
from core.youtube_helper import discover_playlist_videos, normalize_youtube_url
from rag.isolated_engine import query_isolated_rag

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("notesgen.server")

settings = get_settings()

@asynccontextmanager
async def lifespan(_app: FastAPI):
    cleanup_downloads_dir()
    recovered = recover_stale_jobs()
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
        "img-src 'self' data: https://i.ytimg.com https://*.ytimg.com; "
        "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com; "
        "connect-src 'self';"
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
    user = get_user_by_id(payload["user_id"])
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account no longer exists.",
        )
    return user


# ─── Auth Endpoints ─────────────────────────────────────────────────────────────


@app.post("/api/auth/register")
def register(req: RegisterRequest, request: Request):
    _enforce_auth_rate_limit(request, "register")
    email_clean = req.email.strip().lower()
    if "@" not in email_clean or "." not in email_clean.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    if get_user_by_email(email_clean):
        raise HTTPException(status_code=400, detail="An account with this email already exists. Please sign in.")

    pwd_hash = hash_password(req.password)
    user = create_user(name=req.name, email=email_clean, password_hash=pwd_hash)
    token = create_access_token(user_id=user["id"], email=user["email"], name=user["name"])
    return {"token": token, "user": _public_user_payload(user)}


@app.post("/api/auth/login")
def login(req: LoginRequest, request: Request):
    _enforce_auth_rate_limit(request, "login")
    email_clean = req.email.strip().lower()
    user = get_user_by_email(email_clean)
    if not user or not verify_password(req.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Incorrect email or password. Please try again.")

    if needs_password_rehash(user["password_hash"]):
        update_user_password_hash(user["id"], hash_password(req.password))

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
    quota = get_user_quota_summary(current_user["id"])
    remaining = max(0, int(quota["daily_generation_limit"]) - int(quota["daily_generation_used"]))
    if remaining <= 0:
        raise HTTPException(
            status_code=429,
            detail=f"Daily generation limit ({quota['daily_generation_limit']}/day) reached.",
        )

    # Queue only first selected lecture immediately when concurrency is 1, and return remaining queued metadata
    selected = req.urls[: min(len(req.urls), max(1, remaining))]
    first_url = selected[0]
    try:
        job = enqueue_youtube_job(
            user_id=current_user["id"],
            url=first_url,
            language=req.language,
            note_style=req.style,
            subject_hint=req.subject_hint,
            folder_id=req.folder_id,
            source_type="playlist_item",
            run_async=True,
        )
    except QuotaExceededError as exc:
        raise HTTPException(status_code=429, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return {
        "started_job": job,
        "accepted_urls": selected,
        "deferred_urls": selected[1:],
        "skipped_due_to_quota": req.urls[len(selected) :],
    }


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
    contents = await file.read()
    if not contents:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(contents) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Uploaded file exceeds the {s.max_upload_mb} MB server limit.",
        )

    temp_path = os.path.join(get_downloads_dir(), f"upload_{uuid.uuid4().hex[:10]}{ext}")
    with open(temp_path, "wb") as f:
        f.write(contents)

    try:
        return enqueue_upload_job(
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
        raise HTTPException(status_code=429, detail=str(exc))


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
    token: Optional[str] = None,
    authorization: Optional[str] = Header(None),
):
    """SSE endpoint streaming real generation stages (supports Authorization header or query token for EventSource)."""
    raw_token = None
    if authorization and authorization.startswith("Bearer "):
        raw_token = authorization.split(" ", 1)[1].strip()
    elif token:
        raw_token = token.strip()
    if not raw_token:
        raise HTTPException(status_code=401, detail="Authentication required.")
    payload = decode_access_token(raw_token)
    if not payload or "user_id" not in payload:
        raise HTTPException(status_code=401, detail="Invalid or expired token.")
    user_id = payload["user_id"]

    initial = get_job(job_id, user_id=user_id)
    if not initial:
        raise HTTPException(status_code=404, detail="Generation job not found.")

    async def event_generator():
        last_fingerprint = ""
        while True:
            current = get_job(job_id, user_id=user_id)
            if not current:
                break
            fingerprint = f"{current['status']}|{current.get('completed_chapters')}|{current.get('current_step')}|{current.get('chat_id')}"
            if fingerprint != last_fingerprint:
                last_fingerprint = fingerprint
                yield f"data: {json.dumps(current, ensure_ascii=False)}\n\n"
            if current["status"] in {"COMPLETED", "FAILED", "CANCELLED"}:
                break
            await asyncio.sleep(0.8)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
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

    contents = await file.read()
    if not contents or len(contents) > s.max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=400, detail=f"File must be non-empty and <= {s.max_upload_mb} MB.")

    temp_path = os.path.join(get_downloads_dir(), f"upload_{uuid.uuid4().hex[:10]}{ext}")
    with open(temp_path, "wb") as f:
        f.write(contents)

    try:
        job = enqueue_upload_job(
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
        raise HTTPException(status_code=429, detail=str(exc))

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

    allowed, quota_msg = check_user_chat_quota(current_user["id"])
    if not allowed:
        raise HTTPException(status_code=429, detail=quota_msg)

    question = req.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    user_msg = add_message(chat_id, "user", question)
    try:
        answer = query_isolated_rag(
            chat_id=chat_id,
            question=question,
            video_title=chat["title"],
            language=chat.get("language", "english"),
            recent_history=chat.get("messages", []),
            user_id=current_user["id"],
            langsmith_extra={
                "metadata": {"request_id": request_id, "chat_id": chat_id, "user_id": current_user["id"]},
                "tags": ["doubt_tutor"],
            },
        )
        record_usage(current_user["id"], "chat", provider="rag")
    except Exception as exc:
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
        file_path = frontend_dist / full_path
        if file_path.exists() and file_path.is_file():
            return FileResponse(file_path)
        return FileResponse(frontend_dist / "index.html")


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", 8000))
    uvicorn.run("server:app", host="0.0.0.0", port=port)
