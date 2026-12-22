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
- **Persistent Jobs, Caching, Rate Limiting & Evaluations**: Database-backed background jobs with Server-Sent Events (SSE) + polling fallback, per-chapter checkpoints, 5-layer caching, per-user/global rate limits, circuit breakers, deterministic quality checks, and zero-AI-call ReportLab PDF export.

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    UI["React 19 + TypeScript SPA<br/>(Light/Dark Themes, KaTeX, Mermaid, YouTube IFrame)"] -->|REST + Bearer JWT + SSE| API["FastAPI Server (server.py)<br/>Security Headers, CSP, X-Request-ID"]

    API --> Auth["Auth & Security (core/auth.py)<br/>bcrypt + Legacy PBKDF2 Upgrade, HS256 JWT, Rate Limit"]
    API --> DB["PostgreSQL or local SQLite (core/db.py)<br/>users, folders, chats, messages, bookmarks, jobs, cache, usage"]
    API --> Jobs["Job Manager (core/job_manager.py)<br/>Bounded ThreadPoolExecutor(2), Checkpoints, Stale Recovery"]

    Jobs --> Cache["5-Layer Cache (core/cache.py)<br/>metadata, evidence, notes, revision, practice"]
    Jobs --> Ingest["Ingestion Layer"]
    Ingest -->|Primary| Gem["Gemini Video Understanding (core/gemini_video.py)<br/>google-genai SDK (gemini-2.5-flash fallback pool)"]
    Ingest -->|Fallback 1| YT["Authorized YouTube Captions (core/youtube_helper.py)<br/>youtube-transcript-api + Playlist Discovery"]
    Ingest -->|Fallback 2| Up["Uploaded Media (core/audio_processor.py + core/transcriber.py)<br/>FFmpeg 64kbps MP3 + Groq Cloud Whisper"]

    Ingest --> Guard["Guardrails (core/guardrail.py)<br/>URL SSRF Allowlist, Injection Check, Educational Filter"]
    Guard --> Gen["Structured Notes Engine (core/notes_generator.py + core/prompts.py)<br/>Pydantic v2 Validation + Bounded Repair"]
    Gen --> Eval["Deterministic Evaluator (core/evaluator.py)<br/>Coverage, Timestamps, Analogies, Language, Repetition"]

    Gen --> RAGIndex["Lecture retrieval from stored evidence (rag/isolated_engine.py + rag/retrieval.py)<br/>TF-IDF (<1MB RAM) + Chapter/Timestamp Boost"]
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
6. **Validation, RAG Indexing & Workspace Delivery**: Runs deterministic evaluations (`evaluate_lecture_document`), stores the `LectureDocument` in the database, builds a lightweight `< 1 MB` per-chat TF-IDF index combining source evidence and structured concepts, and notifies the UI via SSE (`/api/jobs/{job_id}/stream`).
7. **Doubt Tutoring & PDF Export**: Doubt Tutor (`POST /api/chats/{chat_id}/chat`) retrieves chapter/timestamp-boosted chunks, normalizes short follow-ups (e.g., `"code for this"`), executes cross-provider fallback (`Gemini ↔ Groq`), logs full LangSmith spans (`rag_doubt_tutor` + `wrap_gemini`), and attaches `trace_id`. PDF export (`GET /api/chats/{chat_id}/export-pdf`) renders downloadable PDFs with zero AI calls.

---

## 📁 Repository Structure

```text
├── server.py                      # Thin FastAPI entrypoint (`uvicorn server:app`)
├── main.py                        # Optional terminal CLI pipeline
├── compose.yaml                   # Local Docker Compose configuration
├── Dockerfile                     # Multi-stage Docker build (Node 20 + Python 3.11 + FFmpeg)
├── requirements.txt               # Lightweight Python dependencies (< 512 MB RAM cloud compatible)
├── pyproject.toml                 # Project metadata & dependency specification
├── .env.example                   # Sanitized environment template (no real secrets)
├── api/
│   ├── app.py                     # FastAPI app setup, lifespan, CORS, CSP headers & SPA host
│   ├── dependencies.py            # Shared auth, rate-limit & user serialization dependencies
│   ├── schemas.py                 # Pydantic request validation schemas
│   └── routes/                    # auth.py, jobs.py, chats.py, library.py, tutor.py
├── core/
│   ├── config.py                  # Centralized settings, model allowlists & ALLOW_PAID_USAGE guard
│   ├── db/                        # connection.py, postgres.py, schema.py, users.py, chats.py,
│   │                              # library.py, usage.py, migrate_postgres.py
│   ├── security/                  # auth.py, accounts.py, guardrail.py, rate_limiter.py
│   ├── ai/                        # schemas.py, prompts.py, provider_router.py, gemini_video.py,
│   │                              # notes_generator.py, live_notes.py, evaluator.py
│   ├── media/                     # youtube_helper.py, audio_processor.py, transcriber.py, pdf_exporter.py
│   └── jobs/                      # cache.py, manager.py
├── rag/
│   ├── isolated_engine.py         # User- and lecture-isolated RAG Q&A with injection protection
│   └── retrieval.py               # Chapter-aware & timestamp-boosted TF-IDF retrieval
├── frontend/
│   └── src/
│       ├── App.tsx                # Top-level layout orchestrator
│       ├── api/                   # client.ts, auth.ts, jobs.ts, chats.ts, library.ts, index.ts
│       ├── hooks/                 # useThemePreferences, useWorkspaceSession, useJobStream, useActiveLecture
│       ├── types.ts               # TypeScript schemas matching core/ai/schemas.py
│       ├── utils/                 # chatTitle, diagram, flow, formatTime, webDiagrams
│       └── components/            # HeroInput, Sidebar, TopNav, ChapterNavigation, NotesViewer,
│                                  # ContentBlock, FormulaBlock, DiagramBlock, CodeBlock, RevisionView,
│                                  # PracticeView, SourceViewer, StudyCompanion, ChatBox,
│                                  # GenerationProgress, LibraryView, AuthPages, ThemeSettings
└── tests/
    ├── conftest.py                # Isolated temporary DATA_DIR & test configuration fixtures
    ├── unit/                      # Auth, config, URL SSRF, cache, circuit breaker, PDF tests
    ├── integration/               # v1->v2 DB migrations, user isolation, jobs, fallback, RAG, Postgres tests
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
| `DATABASE_URL` | PostgreSQL | Server-only connection string for all application tables. |
| `DATA_DIR` | Optional | Local scratch files and SQLite data when PostgreSQL is disabled. |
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

## Lecture timing and language

For YouTube, set YOUTUBE_DATA_API_KEY on the server for reliable duration metadata.
The app can also read a matching public YouTube player duration. If neither is
available it uses timestamped captions only. Without either timing source, upload
the lecture. Existing YouTube notes offer a new full-video copy and retain the
original notes, bookmarks and progress.

Choose English, Hinglish or Hinglish + English when starting a lecture. My Library
groups the results by language within the current subject and search filter.
Bilingual chapters pair a Hinglish intuition with English explanations and share
code, diagrams and quizzes. Automatic diagrams use the chapter response first
and allow one extra flow request per chapter when a process needs one.

## Owner usage dashboard

1. After deploying, sign in and open Settings → Account ID. Copy the ID from
   your own account to NOTES_OWNER_USER_ID in the web service environment.
   Leaving this unset disables access. Never use an email address for this value.
2. Optionally set GEMINI_MONTHLY_TOKEN_BUDGET and GROQ_MONTHLY_TOKEN_BUDGET
   to nonnegative integer token counts for reporting. Redeploy and log in again.
3. Open Settings → Owner dashboard. Expand a provider for per-model and per-task
   totals. Usage covers all users for the current UTC month from deployment.
   These are planning budgets, not hard caps or provider balances. Calls without
   usage metadata and audio billed in minutes are excluded. Provider totals
   can include additional tokens beyond visible input and output.

Gemini extracts video evidence. With both keys configured, Groq handles the
first attempt at structured text generation, including explanations and flows.
Set NOTES_TEXT_PROVIDER=gemini to reverse the structured text preference.
Fallback and repair requests can consume tokens. Reuse cached evidence across
languages and avoid forcing regeneration when changing the output format.

## Login and signup

Use /login for existing accounts and /signup for new accounts. The app checks
the browser session before showing either form. Set JWT_SECRET to the same
strong, private value on every deployment. Changing it invalidates saved sessions.

New passwords must contain 12–256 characters, including an uppercase letter,
a lowercase letter, a digit and a symbol. Existing passwords still work for login.

### Password recovery

Use the unified PostgreSQL database (`DATABASE_URL`) or local SQLite. Recovery
is disabled on older installations that use only `ACCOUNT_DATABASE_URL`.
The reset table is created automatically at startup.

In the Render web service environment, set `RESEND_API_KEY` to a Resend sending
key and `RESET_EMAIL_FROM` to a sender on your verified domain. Set
`PUBLIC_APP_URL` to your public HTTPS origin without a path if you use a
custom domain. Otherwise NotesGen uses `RENDER_EXTERNAL_URL`. Keep these
settings on the backend. Disable email click tracking for reset links.

1. Verify your sending domain in [Resend](https://resend.com/domains) and
   create a [sending-only key](https://resend.com/api-keys) for that domain.
2. In the Render web service, open **Environment** and add the two variables
   above. Use a sender such as `reset@your-verified-domain.com`. Leave
   `JWT_SECRET` and `DATABASE_URL` unchanged.
3. Deploy the changes. Open `/api/health` and check that
   `password_recovery_configured` is `true`. If false, the startup logs
   identify missing settings. This check does not contact the email provider
   or validate delivery.

After deployment, open /login and use **Forgot password?** with a test account.
Open the email link, choose a new password and log in again. The account
should retain its library. The old password, old sessions and used link should
all fail. Links expire after 15 minutes. Wait at least a minute before requesting
another link. Only the most recent link works.

### PostgreSQL on Render

Use one direct PostgreSQL database for the web service and its job worker. Set
`DATABASE_URL` to the internal connection URL in the Render web service's Environment
settings. Use a dedicated role with permission to create the `notesgen_private` schema.
Require TLS on Render by setting `sslmode=require` in the URL. Keep `JWT_SECRET` unchanged.
Never use a frontend variable for either secret.

With `DATABASE_URL` configured, startup initializes all tables in PostgreSQL and fails
if the database is unreachable. On Render, startup also fails if the URL is missing. With no URL, local development still uses SQLite.
The old `ACCOUNT_DATABASE_URL` setting alone enables only the legacy login store.
If you used that store, point `DATABASE_URL` at the **same database**. On first
initialization, existing `notesgen_private.accounts` identities are copied into
`notesgen_private.users`. The legacy table remains untouched. Remove the old variable
after verifying the switch. Full mode never reads from a second database.

For a fresh start, create a new empty database and skip the SQLite import.
Deploy with `DATABASE_URL` set and verify `"storage": "postgresql"` at
`/api/health`. Register one account, create a note, restart the service and
confirm both survive. No persistent web disk or pgAdmin connection is needed.

Installations that need to retain existing records should
complete the import below **before** accepting new writes or redeploying a service
with ephemeral local data.

### Import an existing SQLite database

1. Stop new writes and finish or cancel untranscribed uploads. Secure a consistent
   backup of the **correct** database before any restart. On an ephemeral host,
   obtain the backup while that instance is still accessible. Use SQLite's backup
   API when WAL is active. A local developer database may differ from Render's.
2. Install `requirements.txt` in the migration environment. It includes psycopg.
   For uv, use `uv run --with "psycopg[binary]>=3.2,<4" python ...`.
   Set `DATABASE_URL` privately in that environment. From a laptop use the external
   PostgreSQL URL over TLS. Keep backups outside the repository and Docker context.
3. Run the following from the project root, substituting the backup path.

```sh
python -m core.db.migrate_postgres /private/notesgen.db --check-source
python -m core.db.migrate_postgres /private/notesgen.db
# Only after verifying the source counts and successful rollback rehearsal
python -m core.db.migrate_postgres /private/notesgen.db --apply
```

The importer upgrades a temporary SQLite copy. It transfers accounts, preferences,
folders, lectures, messages, bookmarks, personal notes, practice attempts, jobs,
checkpoints, saved diagrams, cache and usage records in one transaction.
It excludes old provider keys and machine-specific paths. Matching account
IDs and emails retain their PostgreSQL password hashes. Conflicting identities,
duplicate inserts and repeated imports stop the transaction.

4. Set the web service's `DATABASE_URL`, deploy one instance, and compare counts in
   pgAdmin. Sign in with an existing account, open a lecture and try the tutor.
   Verify again after restart. Keep the source backup until verified. If rollback
   is needed, stop writes and reconcile anything added after the switch first.

```sql
SELECT (SELECT count(*) FROM notesgen_private.users) AS users,
       (SELECT count(*) FROM notesgen_private.chats) AS lectures,
       (SELECT count(*) FROM notesgen_private.messages) AS messages;
```

In PostgreSQL mode, the tutor derives its index from stored lecture evidence.
Pending uploads are stored in 1 MiB parts until transcription or job cleanup.
Allow database capacity for concurrent uploads. FFmpeg still needs writable
temporary space. A persistent web disk is optional in this mode.

For a live integration test only, set `NOTESGEN_TEST_DATABASE_URL` to a new disposable
database named `notesgen_test` and run `python -m pytest tests/integration/test_postgres.py`.
The test leaves synthetic data there. Never use production for tests.

### Diagrams

NotesGen draws process and architecture diagrams from structured lecture content with ELK.js and SVG.
In a saved structured lecture, choose **Generate flow diagram** under a concept or **Regenerate flow**
below its diagram. Each successful manual generation uses one tutor question. Automatic diagrams
are part of chapter generation. The app saves the nodes and explanation with the lecture.
Use SVG or PNG to download the diagram, or export detailed notes for a vector PDF.
Flows support a single start, up to 12 nodes and five nodes per row. Cycles and labeled decisions
can still use Mermaid.

Diagram search has been removed. Previously saved images still load from Wikimedia
Commons with their attribution. The queue illustration is bundled with the app.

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
3. Configure `DATABASE_URL` on the web service as above. The login-only variable cannot replace it.
4. Set `JWT_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-2.5-flash`, `GROQ_API_KEY`, `LANGCHAIN_TRACING_V2=true`, `LANGCHAIN_API_KEY`, `LANGCHAIN_PROJECT=NotesGen-AI`, and `ALLOW_PAID_USAGE=false` in Render Environment Variables.

---

## 📜 License

Distributed under the **MIT License**.
