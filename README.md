---
title: NotesGen AI 2.0
emoji: 📚
colorFrom: amber
colorTo: red
sdk: docker
app_port: 8000
pinned: true
license: mit
short_description: Multimodal AI learning platform turning lectures into structured notes, revision sheets, interactive practice, and grounded doubt tutoring
---

<div align="center">

# 📚 NotesGen AI 2.0
### *Don't just watch. Understand.*

A multimodal AI learning platform that transforms educational YouTube videos, playlists, and uploaded lecture recordings into concept-complete structured notes, visual explanations, rapid revision sheets, interactive practice quizzes, and a topic-isolated RAG doubt tutor—with **zero user API-key setup**.

[![Deployed on Render](https://img.shields.io/badge/Deployed%20on-Render-46E3B7?style=for-the-badge&logo=render&logoColor=000000)](https://render.com)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![React 19](https://img.shields.io/badge/React%2019-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev)
[![Google GenAI](https://img.shields.io/badge/Google%20GenAI-Gemini%20Video-4285F4?style=for-the-badge&logo=google&logoColor=white)](https://ai.google.dev)
[![Groq](https://img.shields.io/badge/Groq%20Cloud-F55036?style=for-the-badge&logo=groq&logoColor=white)](https://groq.com)
[![LangSmith](https://img.shields.io/badge/LangSmith-Observability-blue?style=for-the-badge&logo=langchain)](https://smith.langchain.com)

</div>

---

## ✨ Core Capabilities

- **Zero-BYOK Server-Managed AI**: Users sign in and paste a link immediately—no personal Gemini, Groq, or LangSmith API keys required.
- **Direct YouTube Video Understanding (`google-genai`)**: Analyzes spoken explanations, whiteboards, presentation slides, on-screen code, mathematical derivations, diagrams, real-world analogies, solved examples, and timestamps directly from public YouTube URLs (`types.FileData` + `types.VideoMetadata` timeline offsets).
- **Compliant Multi-Stage Ingestion Fallbacks**: Automatically falls back to authorized YouTube captions (`youtube-transcript-api`) or user-uploaded audio/video files via FFmpeg (`64 kbps` MP3, `<= 22 MB` chunks) + Groq Cloud Whisper—without unauthorized YouTube downloading or access-control circumvention.
- **Playlist Discovery & Quota-Safe Queuing**: Discovers public playlist lectures via YouTube Data API v3 or YouTube's official public Atom RSS feed and queues selected lectures sequentially within user quota.
- **Typed Structured Schema (`schemaVersion: 2`)**: Pydantic-validated `LectureDocument` with 20 specialized content block types (`heading`, `paragraph`, `definition`, `intuition`, `analogy`, `example`, `step_list`, `bullet_list`, `table`, `formula` via KaTeX, `code` with copy button, `diagram` via SVG or sanitized Mermaid, `dry_run`, `observation`, `warning`, `key_takeaway`, `comparison`, `question`, `solution`, `source_reference`). Legacy v1 Markdown notes remain supported.
- **Subject-Aware Teaching Templates & Honest Attribution**: Automatically selects tailored templates for **DSA**, **Programming**, **Mathematics**, **Science & Engineering**, **System Design & AI**, and **General Theory**, separating `Instructor` observations from `AI Explanation` / `AI Example`.
- **Three-Panel Learning Workspace**:
  - **Left Panel**: Collapsible chapter & nested concept outline, reading progress, and *Mark Understood* tracking.
  - **Center Panel**: Four modes—`Understand` | `Revise` (chapter/full summaries, formulas, flip flashcards, checklist) | `Practice` (MCQ, True/False, Short Answer, Explain, Numerical, Coding with saved progress & weak-area flags) | `Source` (timestamped captions vs. multimodal visual/audio evidence).
  - **Right Panel**: Seekable embedded YouTube player (clicking any timestamp jumps the video), topic-isolated RAG Doubt Tutor, personal chapter notes, concept bookmarks, and chapter takeaways—plus full-screen Focus mode.
- **Persistent Jobs, Caching, Rate Limiting & Evaluations**: SQLite-backed background jobs with Server-Sent Events (SSE) + polling fallback, per-chapter checkpoints, 5-layer caching, per-user/global rate limits, circuit breakers, deterministic quality checks, and zero-AI-call ReportLab PDF export.

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    UI["React 19 + TypeScript SPA<br/>(Light/Dark Themes, KaTeX, Mermaid, YouTube IFrame)"] -->|REST + Bearer JWT + SSE| API["FastAPI Server (server.py)<br/>Security Headers, CSP, X-Request-ID"]

    API --> Auth["Auth & Security (core/auth.py)<br/>bcrypt + Legacy PBKDF2 Upgrade, HS256 JWT, Rate Limit"]
    API --> DB["SQLite WAL Store (core/db.py)<br/>users, folders, chats, messages, bookmarks, jobs, cache, usage"]
    API --> Jobs["Job Manager (core/job_manager.py)<br/>Bounded ThreadPoolExecutor(2), Checkpoints, Stale Recovery"]

    Jobs --> Cache["5-Layer Cache (core/cache.py)<br/>metadata, evidence, notes, revision, practice"]
    Jobs --> Ingest["Ingestion Layer"]
    Ingest -->|Primary| Gem["Gemini Video Understanding (core/gemini_video.py)<br/>google-genai SDK (gemini-2.5-flash fallback pool)"]
    Ingest -->|Fallback 1| YT["Authorized YouTube Captions (core/youtube_helper.py)<br/>youtube-transcript-api + Playlist Discovery"]
    Ingest -->|Fallback 2| Up["Uploaded Media (core/audio_processor.py + core/transcriber.py)<br/>FFmpeg 64kbps MP3 + Groq Cloud Whisper"]

    Ingest --> Guard["Guardrails (core/guardrail.py)<br/>URL SSRF Allowlist, Injection Check, Educational Filter"]
    Guard --> Gen["Structured Notes Engine (core/notes_generator.py + core/prompts.py)<br/>Pydantic v2 Validation + Bounded Repair"]
    Gen --> Eval["Deterministic Evaluator (core/evaluator.py)<br/>Coverage, Timestamps, Analogies, Language, Repetition"]

    Gen --> RAGIndex["Per-Lecture JSON Index (rag/isolated_engine.py + rag/retrieval.py)<br/>TF-IDF (<1MB RAM) + Chapter/Timestamp Boost"]
    API --> PDF["PDF Exporter (core/pdf_exporter.py)<br/>ReportLab Standard / Handwritten / Light / Dark"]

    Gem --> Router["Provider Router & Observability (core/provider_router.py + core/rate_limiter.py)<br/>Cross-Provider Fallback (Gemini <-> Groq), Circuit Breaker, LangSmith wrap_gemini"]
    Gen --> Router
    RAGIndex --> Router
```

---

## 🔄 End-to-End Request Lifecycle

1. **Authentication**: Users sign up or log in (`/api/auth/register`, `/api/auth/login`). Passwords use `bcrypt` (legacy `pbkdf2:sha256` hashes verify cleanly and auto-upgrade on login). Every request receives a correlation `X-Request-ID`.
2. **Job Creation & Deduplication**: Submitting a YouTube URL (`POST /api/jobs/youtube`) validates against the YouTube SSRF allowlist, normalizes to a canonical `video_id`, prevents duplicate active jobs, enforces daily/concurrent quotas, and creates a persistent row in `generation_jobs`.
3. **Multi-Layer Cache Lookup**: Checks `lecture_cache` (`notes` layer) keyed by `(video_id, source_version, timeline_start, timeline_end, language, note_format, model_config, prompt_version, schema_version)`. Public lecture cache never shares private chats, uploads, or personal notes across users.
4. **Multimodal Ingestion & Fallback**:
   - Attempts Gemini Direct Video Understanding (`gemini-2.5-flash` with fallback across `gemini-3.8-flash` and `gemini-4-hydrogen`).
   - If unavailable, falls back to authorized YouTube captions (`youtube-transcript-api`) with optional timeline slicing.
   - Users can also upload local recordings (`POST /api/jobs/upload`), converted on-disk with FFmpeg and transcribed via Groq Cloud Whisper.
5. **Guardrail → Outline → Chapter Checkpointing**: Validates educational intent, identifies topic-transition chapters (`LectureOutlineResponse`), and generates each chapter (`ChapterGenerationPayload`) sequentially—saving partial chapters after every step.
6. **Validation, RAG Indexing & Workspace Delivery**: Runs deterministic evaluations (`evaluate_lecture_document`), stores the `LectureDocument` in SQLite, builds a lightweight `< 1 MB` per-chat TF-IDF index combining source evidence and structured concepts, and notifies the UI via SSE (`/api/jobs/{job_id}/stream`).
7. **Doubt Tutoring & PDF Export**: Doubt Tutor (`POST /api/chats/{chat_id}/chat`) retrieves chapter/timestamp-boosted chunks, normalizes short follow-ups (e.g., `"code for this"`), executes cross-provider fallback (`Gemini ↔ Groq`), logs full LangSmith spans (`rag_doubt_tutor` + `wrap_gemini`), and attaches `trace_id`. PDF export (`GET /api/chats/{chat_id}/export-pdf`) renders downloadable PDFs with zero AI calls.

---

## 📁 Repository Structure

```text
├── server.py                      # FastAPI REST API, SSE streaming, security headers & SPA host
├── app.py                         # Optional Streamlit prototype UI
├── main.py                        # Optional terminal CLI pipeline
├── Dockerfile                     # Multi-stage Docker build (Node 20 + Python 3.11 + FFmpeg)
├── requirements.txt               # Lightweight Python dependencies (< 512 MB RAM cloud compatible)
├── pyproject.toml                 # Project metadata & dependency specification
├── .env.example                   # Sanitized environment template (no real secrets)
├── core/
│   ├── config.py                  # Centralized settings, model allowlists & ALLOW_PAID_USAGE guard
│   ├── auth.py                    # bcrypt + legacy PBKDF2 verification, HS256 JWT & auth rate limiter
│   ├── db.py                      # SQLite WAL persistence & non-destructive schema migrations
│   ├── provider_router.py         # Cross-provider router (Gemini <-> Groq), LangSmith wrap_gemini & telemetry
│   ├── rate_limiter.py            # Per-user quotas, global RPM pacing, backoff & circuit breaker
│   ├── schemas.py                 # Pydantic v2 schemas (LectureDocument, Chapter, Concept, ContentBlock)
│   ├── prompts.py                 # Subject-aware templates & English/Hinglish instructions
│   ├── gemini_video.py            # Official google-genai YouTube video understanding & JSON repair
│   ├── youtube_helper.py          # SSRF-safe URL normalization, playlist discovery & caption extraction
│   ├── audio_processor.py         # Zero-RAM FFmpeg conversion & 22MB audio chunking for uploads
│   ├── transcriber.py             # Groq Cloud Whisper transcription (cloud OOM safe)
│   ├── guardrail.py               # Educational classifier, injection detection & input sanitization
│   ├── notes_generator.py         # Structured chapter-by-chapter generation + legacy Markdown fallback
│   ├── cache.py                   # 5-layer SHA-256 keyed lecture cache
│   ├── job_manager.py             # Persistent SQLite job worker, checkpoints, cancellation & recovery
│   ├── evaluator.py               # Deterministic note & RAG evaluation metrics
│   ├── pdf_exporter.py            # ReportLab PDF generator (standard/handwritten, light/dark, chapter/full)
│   └── summarizer.py              # Legacy map-reduce summarizer & title generator
├── rag/
│   ├── isolated_engine.py         # User- and lecture-isolated RAG Q&A with injection protection
│   └── retrieval.py               # Chapter-aware & timestamp-boosted TF-IDF retrieval
├── frontend/
│   └── src/
│       ├── App.tsx                # Workspace state, SSE job tracking, 3-panel layout & themes
│       ├── api.ts                 # Typed REST & SSE client
│       ├── types.ts               # TypeScript schemas matching core/schemas.py
│       └── components/            # HeroInput, Sidebar, TopNav, ChapterNavigation, NotesViewer,
│                                  # ContentBlock, FormulaBlock, DiagramBlock, CodeBlock, RevisionView,
│                                  # PracticeView, SourceViewer, StudyCompanion, ChatBox,
│                                  # GenerationProgress, LibraryView, AuthModal, ThemeSettings
└── tests/
    ├── conftest.py                # Isolated temporary DATA_DIR & test configuration fixtures
    ├── unit/                      # Auth, config, URL SSRF, cache, circuit breaker, PDF tests
    ├── integration/               # v1->v2 DB migrations, user isolation, jobs, fallback, RAG quota tests
    └── evaluation/                # Lecture quality & RAG grounding evaluation tests
```

---

## 🔌 Key API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Health check & public server capabilities |
| `POST` | `/api/auth/register` / `/api/auth/login` | Rate-limited user registration & login (`HS256` JWT) |
| `GET` / `PUT` | `/api/auth/me` / `/api/auth/preferences` | Profile, quota summary, LangSmith status & theme/font settings |
| `POST` | `/api/playlists/discover` | Discover public YouTube playlist lectures |
| `POST` | `/api/jobs/youtube` / `/api/jobs/upload` / `/api/jobs/playlist-queue` | Start persistent background note generation jobs |
| `GET` / `POST` | `/api/jobs/{job_id}` / `/api/jobs/{job_id}/stream` / `/cancel` | Poll, SSE-stream, or cancel generation jobs |
| `GET` / `PATCH` / `DELETE` | `/api/chats` / `/api/chats/{chat_id}` | Search, open, rename, organize, track progress, or delete lectures |
| `POST` | `/api/chats/{chat_id}/chat` | Topic-isolated RAG Doubt Tutor (returns `trace_id`) |
| `GET` | `/api/chats/{chat_id}/export-pdf` | Download chapter or full-lecture PDF (`standard`/`handwritten`, `light`/`dark`) |
| `GET` / `POST` / `DELETE` | `/api/folders`, `/api/bookmarks`, `/api/chats/{id}/personal-notes`, `/api/chats/{id}/practice/attempt` | Subject folders, concept bookmarks, personal notes, and practice history |

---

## 🔐 Environment Variables

Copy [.env.example](file:///d:/Projects/AI-Video-Assistant/AI-Video-Assistant--main/.env.example) to `.env` for local runs, or configure in Render's **Environment** tab:

| Variable | Required | Default / Notes |
|---|---|---|
| `JWT_SECRET` | **Required in cloud** | Strong random secret (32+ chars) for signing `HS256` JWT tokens. |
| `GEMINI_API_KEY` | **Recommended** | Server-side Google Gemini key for multimodal video understanding & primary LLM. |
| `GEMINI_MODEL` | Optional | `gemini-2.5-flash` (auto-falls back across `gemini-3.8-flash` / `gemini-4-hydrogen`). |
| `GEMINI_LIGHT_MODEL` | Optional | `gemini-2.5-flash`. |
| `GROQ_API_KEY` | **Recommended** | Server-side Groq key for Whisper audio uploads & cross-provider fallback. |
| `GROQ_MODEL` | Optional | `openai/gpt-oss-120b`. |
| `YOUTUBE_DATA_API_KEY` | Optional | Official YouTube Data API v3 key for full playlist durations & pagination. |
| `LANGCHAIN_API_KEY` | Optional | Server-side LangSmith key for tracing (`NotesGen-AI`). |
| `LANGCHAIN_TRACING_V2` | Optional | `true` (auto-enabled when `LANGCHAIN_API_KEY` is set unless explicitly `false`). |
| `LANGCHAIN_PROJECT` | Optional | `NotesGen-AI`. |
| `DATA_DIR` | Optional | `./data` locally; set to `/var/data` when using a Render Persistent Disk. |
| `ALLOW_PAID_USAGE` | Optional | `false` (blocks paid-only Gemini models in the router; also configure hard provider caps). |
| `DAILY_GENERATION_LIMIT` | Optional | `2` generations/user/day. |
| `DAILY_CHAT_LIMIT` | Optional | `20` Doubt Tutor messages/user/day. |
| `MAX_VIDEO_DURATION_MINUTES` | Optional | `60`. |
| `MAX_CONCURRENT_JOBS_PER_USER` | Optional | `1`. |
| `CORS_ORIGINS` | Optional | Comma-separated allowed origins. |

---

## 💻 Local Setup & Tests

```bash
# 1. Backend environment
python -m venv .venv
.venv\Scripts\activate          # Windows (or: source .venv/bin/activate on Linux/macOS)
pip install -r requirements.txt
cp .env.example .env            # Add JWT_SECRET, GEMINI_API_KEY, GROQ_API_KEY

# 2. Build frontend
cd frontend
npm install
npm run build
cd ..

# 3. Run unified server (http://localhost:8000)
python server.py
```

Run tests and production build verification:
```bash
.venv\Scripts\python.exe -m pytest -v
cd frontend && npm run build
```

---

## Login and signup

Use /login for existing accounts and /signup for new accounts. The app checks
the browser session before showing either form. Set JWT_SECRET to the same
strong, private value on every deployment. Changing it invalidates saved sessions.

For full persistence, mount a persistent disk at /var/data and set DATA_DIR=/var/data.
Back up existing data before switching volumes. A directory name alone does not
create a persistent disk.

For a disposable web server, optionally set ACCOUNT_DATABASE_URL to a private
PostgreSQL connection string on the server. Use a dedicated database role with
permission to create the notesgen_private schema, and require TLS for remote
connections. The Docker build includes psycopg via requirements.txt. For a local
uv run with this option, install psycopg[binary] in the environment as well.
The app creates the accounts table at startup. New accounts and successfully
authenticated local accounts are stored there with their existing IDs and
password hashes. A valid session can restore that account to a fresh local database.
This option covers login only. Notes, diagram selections, jobs, and quota history
still use DATA_DIR. Accounts lost before configuration require a backup.

NotesGen draws process and architecture diagrams from structured lecture content with ELK.js and SVG.
In a saved structured lecture, choose **Generate flow diagram** under a concept or **Regenerate flow**
below its diagram. Each successful manual generation uses one tutor question. Automatic diagrams
are part of chapter generation. The app saves the nodes and explanation with the lecture.
Use SVG or PNG to download the diagram, or export detailed notes for a vector PDF.
Flows support a single start, up to 12 nodes and five nodes per row. Cycles and labeled decisions
can still use Mermaid.

Public YouTube notes can request diagram suggestions from Wikimedia Commons using
topic keywords as the concept enters view. Uploaded media requires a manual search.
Saved diagrams store the source, credit, and image URL, so remote images need a
network connection. The built-in queue comparison is served locally.

## Account and job persistence

For local Docker use, run `docker compose up --build` from the project root with
your existing `.env`. The compose service mounts the project’s `data` folder
at `/app/data`. Stop the local Python server before switching to Docker.
Keep one application process per database. Back up the data directory when the
app is stopped, including private uploads, indexes and the local session key.

Use the same browser and address each time. The browser stores sessions separately
for different hostnames and ports. An expired token requires signing in to the
existing account. The default lifetime is seven days. A temporary network error
offers a retry and keeps the saved session. Local development creates a private
key in the data directory when no signing key is supplied.

The server persists accepted playlist items and resumes unfinished work at startup.
If a later chapter fails, open the unfinished lecture on Home and choose **Resume
from last chapter**. The app stores checkpoints privately until completion.
A host with an ephemeral filesystem needs persistent storage and a stable signing
key to retain accounts and jobs across redeployments.

## 🚀 Docker & Render Deployment

1. Create a **Web Service** on [Render](https://dashboard.render.com) using **Runtime: Docker** (`./Dockerfile`).
2. Set **Health Check Path** to `/api/health`.
3. Attach a **Render Persistent Disk** mounted at `/var/data` and set `DATA_DIR=/var/data` (without a persistent disk, Render's container filesystem resets on redeploys).
4. Set `JWT_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-2.5-flash`, `GROQ_API_KEY`, `LANGCHAIN_TRACING_V2=true`, `LANGCHAIN_API_KEY`, `LANGCHAIN_PROJECT=NotesGen-AI`, and `ALLOW_PAID_USAGE=false` in Render Environment Variables.

---

## 📜 License

Distributed under the **MIT License**.
