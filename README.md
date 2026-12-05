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

Turn lectures into structured notes, visual explanations, revision sheets, and interactive practice—without configuring API keys, extracting transcripts, or manually downloading videos.

[![Deployed on Render](https://img.shields.io/badge/Deployed%20on-Render-46E3B7?style=for-the-badge&logo=render&logoColor=000000)](https://render.com)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![React 19](https://img.shields.io/badge/React%2019-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev)
[![Gemini](https://img.shields.io/badge/Google%20GenAI-Gemini%20Video-4285F4?style=for-the-badge&logo=google&logoColor=white)](https://ai.google.dev)
[![Groq](https://img.shields.io/badge/Groq%20Cloud-F55036?style=for-the-badge&logo=groq&logoColor=white)](https://groq.com)
[![LangSmith](https://img.shields.io/badge/LangSmith-Observability-blue?style=for-the-badge&logo=langchain)](https://smith.langchain.com)

</div>

---

## ✨ What's New in NotesGen AI 2.0

- **Zero-BYOK Centralized AI Credentials**: Server-managed Gemini, Groq, and optional LangSmith credentials—students simply sign in and paste a link.
- **Direct YouTube Video Understanding (`google-genai`)**: Analyzes spoken explanations, whiteboard drawings, presentation slides, code on screen, formulas, diagrams, analogies, and solved examples directly from public YouTube URLs.
- **Automatic Compliant Fallbacks**: Falls back to authorized YouTube captions (`youtube-transcript-api`) or user-uploaded audio/video files (FFmpeg + Groq Cloud Whisper) without unauthorized downloading or access-control circumvention.
- **Playlist Discovery & Queuing**: Inspect public playlists (via YouTube Data API v3 or official public playlist feed), select lectures, and queue safely within quota.
- **Structured Schema (`schemaVersion: 2`)**: Pydantic-validated chapters and concepts rendered with dedicated UI blocks (`definition`, `intuition`, `analogy`, `example`, `step_list`, `table`, `formula` via KaTeX, `code` with copy button, `diagram` via Mermaid, `dry_run`, `warning`, `key_takeaway`, `comparison`, `question`, `solution`). Legacy v1 Markdown notes remain supported.
- **Subject-Aware Prompts & Honest Attribution**: Tailored templates for **DSA**, **Programming**, **Mathematics**, **Science & Engineering**, **System Design & AI**, and **General Theory**, separating `Instructor` observations from `AI Explanation` / `AI Example`.
- **Three-Panel Learning Workspace**:
  - **Left**: Collapsible chapter & concept outline, reading progress, and *Mark Understood*.
  - **Center**: `Understand` | `Revise` (summaries, formulas, flip flashcards, checklist) | `Practice` (MCQ, True/False, Short Answer, Explain, Numerical, Coding) | `Source` (timestamped transcript & multimodal observations).
  - **Right**: Embedded seekable YouTube player, topic-isolated RAG Doubt Tutor, personal chapter notes, bookmarks, and takeaways—plus full-screen Focus mode.
- **Persistent Jobs, Multi-Layer Caching & Cost Controls**: SQLite-backed background jobs with SSE progress streaming, per-chapter checkpoints, public lecture caching, per-user/global rate limiting, circuit breakers, and `ALLOW_PAID_USAGE=false` safeguards.
- **Theme, Typography & PDF Export**: Light (`#F8F7F2`) and Dark (`#111111`) themes, standard editorial (`Fraunces` + `Inter`) or handwritten (`Patrick Hand`) note typography, and zero-AI-call ReportLab PDF export.

---

## 🔄 System Architecture

```text
React 19 + TypeScript + Vite SPA (Light/Dark, KaTeX, Mermaid, YouTube IFrame)
        │ REST + Bearer JWT + SSE (/api/jobs/{id}/stream)
        ▼
FastAPI Server (server.py)
  ├── Security & Auth (core/auth.py): bcrypt + legacy PBKDF2 upgrade, HS256 JWT, rate limiter, CSP
  ├── Persistence (core/db.py): SQLite WAL (users, folders, chats, messages, bookmarks, jobs, cache, usage)
  ├── Job Manager (core/job_manager.py): Bounded worker pool, checkpoints, SSE, multi-layer cache (core/cache.py)
  ├── Ingestion:
  │     ├── Primary: Gemini Video Understanding (core/gemini_video.py via google-genai)
  │     ├── Fallback 1: Authorized YouTube Captions (core/youtube_helper.py)
  │     └── Fallback 2: User File Upload -> FFmpeg 64kbps MP3 -> Groq Whisper (core/audio_processor.py, core/transcriber.py)
  ├── Structured Generation (core/notes_generator.py, core/schemas.py, core/prompts.py)
  ├── Guardrails & Evals (core/guardrail.py, core/evaluator.py, core/rate_limiter.py)
  ├── PDF Export (core/pdf_exporter.py via ReportLab)
  └── Topic-Isolated RAG (rag/isolated_engine.py, rag/retrieval.py via TF-IDF < 1MB RAM)
```

---

## 🔐 Environment Variables

Copy `.env.example` to `.env` for local runs, or configure these in Render's **Environment** tab:

| Variable | Required | Description |
|---|---|---|
| `JWT_SECRET` | **Required in cloud** | Strong random secret used to sign `HS256` user session tokens. |
| `GEMINI_API_KEY` | **Recommended** | Server-side Google Gemini API key for multimodal YouTube video understanding. |
| `GEMINI_MODEL` | Optional | Default `gemini-2.5-flash` (free-tier eligible; auto-falls back across `gemini-3.8-flash` / `gemini-4-hydrogen`). |
| `GEMINI_LIGHT_MODEL` | Optional | Default `gemini-2.5-flash` (used for classification/outlines/repair). |
| `GROQ_API_KEY` | **Recommended** | Server-side Groq key for Whisper upload transcription and text LLM fallback. |
| `GROQ_MODEL` | Optional | Default `openai/gpt-oss-120b`. |
| `YOUTUBE_DATA_API_KEY` | Optional | Official YouTube Data API v3 key for full playlist pagination & durations. |
| `LANGCHAIN_TRACING_V2` | Optional | `true` or `false` (auto-enabled when `LANGCHAIN_API_KEY` is set unless explicitly `false`) for server-side LangSmith tracing. |
| `LANGCHAIN_API_KEY` | Optional | Server-side LangSmith API key. |
| `LANGCHAIN_PROJECT` | Optional | Default `NotesGen-AI`. |
| `DATA_DIR` | Optional | Storage path for SQLite DB, RAG JSON indexes, and temp uploads (e.g., `/var/data` on Render). |
| `ALLOW_PAID_USAGE` | Optional | Default `false`. Blocks paid-only Gemini models in the application router (also set hard billing caps in your provider console!). |
| `DAILY_GENERATION_LIMIT` | Optional | Default `2` generations/user/day. |
| `DAILY_CHAT_LIMIT` | Optional | Default `20` RAG messages/user/day. |
| `MAX_VIDEO_DURATION_MINUTES` | Optional | Default `60`. |
| `MAX_CONCURRENT_JOBS_PER_USER` | Optional | Default `1`. |
| `CORS_ORIGINS` | Optional | Comma-separated allowed origins. |

> **Cost-Protection Note**: Setting `ALLOW_PAID_USAGE=false` prevents the application from selecting paid-only Gemini models (`gemini-4-neon`, `gemini-4-carbon`) and enforces daily/duration caps, **but actual billing prevention depends on keeping billing unlinked or setting hard spending caps in Google AI Studio and Groq Console**.

---

## 💻 Local Setup

### 1. Backend
```bash
python -m venv .venv
# Windows:
.venv\Scripts\activate
# Linux/macOS:
source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env
# Edit .env with your server keys and JWT_SECRET
```

### 2. Frontend Build & Run
```bash
cd frontend
npm install
npm run build
cd ..

python server.py
```
Open `http://localhost:8000` (or run `npm run dev` inside `frontend/` on port `5173` during development).

---

## 🚀 Docker & Render Deployment

1. Create a **Web Service** on [Render](https://dashboard.render.com) connected to your repo with **Runtime: Docker** (`./Dockerfile`).
2. Set **Health Check Path** to `/api/health`.
3. **Attach a Render Persistent Disk** (recommended) mounted at `/var/data` and set `DATA_DIR=/var/data` so `notesgen.db` and `vector_db/` persist across redeploys. Without a persistent disk, Render's container filesystem is ephemeral and resets on deploy/restart.
4. Set `JWT_SECRET`, `GEMINI_API_KEY`, `GROQ_API_KEY`, and `ALLOW_PAID_USAGE=false` in Render Environment Variables.

---

## 🧪 Running Tests

```bash
# Backend unit, integration, migration, and evaluation tests (mocked providers)
.venv\Scripts\python.exe -m pytest tests/unit tests/integration tests/evaluation -v

# Frontend TypeScript check & production bundle
cd frontend && npm run build
```

---

## ⚠️ Operational & Terms Checklist Before Public Launch

- **Gemini API Terms**: Free-tier Gemini API requests may be reviewed/used by Google for product improvement; link a billing account (paid tier) with hard budget caps if processing confidential or user-uploaded private data.
- **YouTube Terms & Limits**: Only public YouTube videos are supported by Gemini video understanding; private, age-restricted, or region-locked videos cannot be analyzed directly and will prompt users to upload their own authorized recording. Free-tier Gemini imposes daily YouTube video duration limits (e.g., 8 hours/day).

---

## 📜 License

Distributed under the **MIT License**.
