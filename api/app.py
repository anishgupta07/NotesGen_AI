"""FastAPI app setup, middleware, routers, and static React SPA hosting."""

from __future__ import annotations

import logging
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from api.routes import auth, chats, jobs, library, tutor
from core.config import get_settings
from core.db import init_db, postgres_enabled
from core.jobs.manager import recover_stale_jobs, start_pending_jobs
from core.security import accounts, recovery

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("notesgen.server")

settings = get_settings()
ROOT_DIR = Path(__file__).resolve().parent.parent
frontend_dist = ROOT_DIR / "frontend" / "dist"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await run_in_threadpool(init_db)
    logger.info("NotesGen storage initialized: %s", "PostgreSQL" if postgres_enabled() else "SQLite")
    await run_in_threadpool(accounts.initialize)
    issues = recovery.configuration_errors()
    if issues:
        logger.warning("Password recovery disabled. %s", ". ".join(issues))
    recovered = await run_in_threadpool(recover_stale_jobs)
    await run_in_threadpool(start_pending_jobs)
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
        "connect-src 'self';"
    )
    return response


@app.exception_handler(accounts.AccountUnavailable)
async def account_unavailable(_request: Request, _exc: accounts.AccountUnavailable):
    return JSONResponse(status_code=503, content={"detail": "Account storage is temporarily unavailable. Retry later."})


app.include_router(auth.router)
app.include_router(jobs.router)
app.include_router(chats.router)
app.include_router(library.router)
app.include_router(tutor.router)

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
