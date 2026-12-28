<p align="center">
  <img src="frontend/public/favicon.svg" alt="NotesGen AI" width="72" height="72" />
</p>

<h1 align="center">NotesGen AI</h1>

<p align="center">
  <strong>Multimodal AI Learning Platform</strong><br />
  Turn YouTube lectures, playlists, and audio/video uploads into structured, timestamped study notes with Excalidraw-style diagrams, an interactive split Whiteboard with Gemini Vision sketch review, revision checklists, 3D flashcards, practice MCQs, a lecture-isolated doubt tutor, and direct vector PDF export.
</p>

<p align="center">
  <a href="https://notesgen-ai-3m8n.onrender.com/"><img alt="Live Demo" src="https://img.shields.io/badge/Live_Demo-notesgen--ai-4F46E5?style=flat-square" /></a>
  <img alt="Python 3.13" src="https://img.shields.io/badge/Python-3.13-3776AB?style=flat-square&logo=python&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black" />
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-REST%20%2B%20SSE-009688?style=flat-square&logo=fastapi&logoColor=white" />
  <img alt="PostgreSQL" src="https://img.shields.io/badge/Database-Neon%20PostgreSQL-336791?style=flat-square&logo=postgresql&logoColor=white" />
  <img alt="Tests" src="https://img.shields.io/badge/Automated%20Tests-134-10B981?style=flat-square" />
  <img alt="License MIT" src="https://img.shields.io/badge/License-MIT-64748B?style=flat-square" />
</p>

<p align="center">
  <a href="#at-a-glance">Metrics</a> &middot;
  <a href="#key-features">Features</a> &middot;
  <a href="#interface-gallery">Screenshots</a> &middot;
  <a href="#run-locally">Run Locally</a> &middot;
  <a href="#architecture">Architecture</a> &middot;
  <a href="#folder-structure">Structure</a> &middot;
  <a href="#deploy-on-render--neon">Deploy</a> &middot;
  <a href="#cicd-pipeline">CI/CD</a> &middot;
  <a href="#tests">Tests</a>
</p>

---

## At a Glance

| Metric | Value | Notes |
| --- | --- | --- |
| **API Surface** | **39** REST endpoints *(40 handlers w/ `HEAD /api/health`)* | Organized across **5** FastAPI route modules |
| **Ingestion Paths** | **3** | Gemini video understanding, YouTube captions, FFmpeg + Groq Whisper |
| **Structured Output** | **20** block types · **8** subject profiles · **7** question types | Pydantic v2 validated across **3** study languages |
| **Diagrams & Stencils** | **19** semantic roles · **9** board stencils | Excalidraw-style Rough.js (`Sketch`/`Clean`) + Mermaid 12 |
| **Syntax Highlighting** | **11** named language families | Lossless single-pass tokenizer (zero `dangerouslySetInnerHTML`) |
| **AI Orchestration** | **3** deterministic LangGraph workflows · **11** YAML prompts | **2** providers (Gemini / Groq) with fallback & circuit breakers |
| **Reliability & Caching** | **5-layer** cache · chapter checkpoints | Resumable SSE jobs backed by Neon PostgreSQL / SQLite |
| **Export & Vision** | **0** extra LLM calls for PDF · **2 MB** sketch uploads | Print CSS vector PDF + Gemini Vision whiteboard critique |
| **Quality & Delivery** | **134** automated tests · **4-stage** CI/CD | **104** pytest + **30** Node unit tests via GitHub Actions |

---

## Key Features

### Multimodal Ingestion, Long-Video Splitting & Manual Queues
- **3 Ingestion Paths** — Direct Gemini multimodal video analysis, YouTube caption extraction fallback, and local audio/video uploads (`MP3`, `WAV`, `M4A`, `MP4`, `WebM`, up to **50 MB**) via FFmpeg + Groq Whisper.
- **Long-Video Part Splitter** — Paste any YouTube URL and click **Split parts** (`POST /api/videos/inspect`, zero LLM calls) to slice lectures into **10m**, **15m**, or **20m** parts with individual **Generate** buttons and progress persistence in `localStorage`.
- **Manual Per-Video Playlist Queue** — Public YouTube playlists load into a persistent queue (`notesgen_study_queue`) rather than firing every video at once. Click **Generate** on a specific video (or **Split** on videos longer than 20 min); completed items automatically flip to **Open Notes**.
- **Video Length Limits** — Hard cap of **60 min** per generation job and **50 MB** per upload. **5–10 min** custom slices run at `1.0 fps` full resolution for sharp code/whiteboard reading; **10–30 min** uses `0.5 fps` balanced mode.

### Teaching-Grade Notes, Trees & Code Rendering
- **3 Study Languages & 2 Depths** — **English**, **Hinglish**, or **Hinglish + English** (bilingual) as either **Detailed Study Notes** or compact **Cheat Sheets**.
- **Safe Inline Formatting (`<RichInlineText />`)** — Deterministic single-pass tokenizer (no `dangerouslySetInnerHTML`) renders `**bold**`, `` `token` `` pills, and `==key line==` highlights into **Problem Context**, **Instructor Analogies**, **Connected Worked Example** timelines (`Result:` footer strips), **Comparisons/Tables**, **KaTeX Formulas**, **Warnings**, and deduplicated **Chapter Key Takeaways**.
- **SVG Tree Parser & IDE Code Blocks** — Automatically turns indented, box-drawing, or compacted ASCII binary trees into clean theme-aware SVG diagrams (and unwraps prose walkthroughs accidentally placed inside backtick fences). Code blocks render with IDE syntax colors across **11** language families (`Python`, `JS/TS`, `C/C++/Java`, `Go`, `Rust`, `SQL`, `Bash`, `JSON`, `YAML`, `HTML/XML`, `CSS`), line numbers, and copy feedback.
- **Excalidraw-Style & Mermaid 12 Diagrams** — Structured `flow` blocks render with deterministic `roughjs` strokes, semantic icons (`client`, `load_balancer`, `server`, `cache`, `database` cylinders, `object_storage`, `queue`, etc.), dashed architectural layer zones, pill edge labels, **Sketch | Clean** toggle, zoom, **SVG / PNG** export, and **Edit on Board**. Also supports Mermaid 12 (`flowchart`, `sequenceDiagram`, `classDiagram`, `stateDiagram-v2`, `erDiagram`, `xychart-beta`, `mindmap`, `architecture-beta`).

### 3-State Progressive Whiteboard & Multimodal Sketch Review
- **`Notes` | `Split` | `Full` Workspace** — Draggable split divider (**30%–70%**, persisted in `localStorage`, double-click to reset `50/50`) with automatic left Chapters sidebar collapse/restore and single-pane `Notes` / `Board` switching on mobile.
- **Chapter-Scoped Boards & Safe Migration** — Saves boards per chapter (`notesgen_whiteboard:<lectureId>:ch:<chapterId>`) and lecture-wide (`:full`) with **320 ms** debounced auto-save (`Saving…` / `Saved`). Legacy single-lecture boards migrate safely into `:full` while keeping the original key as a backup.
- **Engineering Stencil Tray & Tools** — Zero-dependency DPR-scaled HTML5 `<canvas>` with `Select`, `Hand / Pan`, `Pen`, `Shapes` (`Rect`, `Circle`, `Diamond`, `Line`), `Arrow`, `Text`, `Eraser`, `Undo / Redo`, `Zoom / Fit`, **9** semantic engineering stencils, **SVG / PNG** export, **Edit on Board** diagram cloning, **Pin to Board** sticky notes (markup-stripped), and **Sketch First** active-recall cards in **Revise**.
- **Gemini Vision Sketch Critique** — Click **Review Sketch** to attach a lightweight PNG snapshot (validated `PNG`/`JPEG`/`WebP` ≤ **2 MB**) inside the **Ask AI** tab grounded in the active chapter and lecture context, with one-click **Save to Notes** on critique replies.

### Study Workspace, Mobile PWA & Production Reliability
- **Calm Reading Workspace** — Collapsible chapter sidebar with progress rings, **4** study modes (**Understand**, **Revise**, **Practice**, **Source**), **3-tab** slide-over **Study Companion** (**Ask AI**, **Notes**, **Saved**), floating bottom pill, inline video strip + PiP mini-player, `Cmd+K` / `Ctrl+K` palette, **Obsidian Dark** + **Warm Editorial Light** themes, hero typewriter headline, auth constellation canvas, and **Android Web / PWA** support (`viewport-fit=cover`, `interactive-widget=resizes-content`, `100dvh`, maskable icons).
- **Direct Vector PDF Export** — Print Mode + `@media print` CSS renders the Warm Editorial theme with crisp selectable text, callouts, pills, unclipped SVG diagrams, optional chapter page breaks, and saved chapter whiteboard snapshots with **0** extra LLM calls.
- **Production Persistence & Guardrails** — Chapter-checkpointed SSE jobs, **5-layer** cache, **Neon PostgreSQL** (production) / **SQLite** (local fallback), server-managed provider keys, daily quotas, rate limits, circuit breakers, bcrypt + JWT auth, Resend password recovery, LangSmith tracing, owner usage dashboard, and `GET` + `HEAD /api/health` readiness for **UptimeRobot**.

---

## Interface Gallery

All screenshots below were captured at `1440×900` against an isolated local demo database using sample lecture data. Click any image to view full size.

### Authentication (Obsidian Dark)

| Sign In | Sign Up |
| --- | --- |
| [![NotesGen AI Sign In page](docs/screenshots/login.png)](docs/screenshots/login.png) | [![NotesGen AI Sign Up page](docs/screenshots/signup.png)](docs/screenshots/signup.png) |

### Dashboard, Library & Settings (Warm Editorial)

| Home / Generator Dashboard | My Lecture Library |
| --- | --- |
| [![NotesGen AI Home Dashboard](docs/screenshots/home.png)](docs/screenshots/home.png) | [![NotesGen AI Lecture Library](docs/screenshots/library.png)](docs/screenshots/library.png) |

| Workspace Settings & Daily Quota |
| --- |
| [![NotesGen AI Workspace Settings](docs/screenshots/settings.png)](docs/screenshots/settings.png) |

### Study Workspace — Understand & Excalidraw-Style Diagrams

| Understand Tab (Warm Editorial Light) | Understand Tab (Obsidian Dark) |
| --- | --- |
| [![Understand tab in Warm Editorial light mode](docs/screenshots/workspace-understand.png)](docs/screenshots/workspace-understand.png) | [![Understand tab in Obsidian dark mode](docs/screenshots/workspace-dark.png)](docs/screenshots/workspace-dark.png) |

| Excalidraw-Style Flow Diagram & Analogy Card | Study Companion Slide-Over Drawer (3 Tabs) |
| --- | --- |
| [![Sketch flow diagram with semantic icons, dashed layers, and analogy card](docs/screenshots/workspace-understand-detail.png)](docs/screenshots/workspace-understand-detail.png) | [![Study Companion drawer with Ask AI, Notes, and Saved tabs](docs/screenshots/study-companion.png)](docs/screenshots/study-companion.png) |

### Revise, Flashcards, Practice & Source Transcript

| Revise — Key Points Checklist | Revise — 3D Flashcards |
| --- | --- |
| [![Revision key points checklist](docs/screenshots/workspace-revise.png)](docs/screenshots/workspace-revise.png) | [![Interactive flashcard view](docs/screenshots/workspace-flashcards.png)](docs/screenshots/workspace-flashcards.png) |

| Practice — Graded MCQs & Explanations | Source — Searchable Timestamped Transcript |
| --- | --- |
| [![Practice MCQs with graded state and explanation](docs/screenshots/workspace-practice.png)](docs/screenshots/workspace-practice.png) | [![Searchable timestamped source transcript](docs/screenshots/workspace-source.png)](docs/screenshots/workspace-source.png) |

---

## Run Locally

**Requirements:** Python **3.11+** *(pinned `3.13` in CI)*, Node.js **22.14+**, npm, and **FFmpeg** (for uploaded media transcription).

### 1. Configure Environment Variables

Copy [.env.example](.env.example) to `.env` and set a strong random `JWT_SECRET`. Leave unused keys blank.

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Direct YouTube video analysis, multimodal sketch review, and optional text fallback |
| `GROQ_API_KEY` | Whisper transcription for uploads and default structured text provider |
| `NOTES_TEXT_PROVIDER` | `groq` (default) or `gemini` (the other provider acts as fallback) |
| `YOUTUBE_DATA_API_KEY` | Optional YouTube metadata lookup for duration verification |
| `DATABASE_URL` | Direct (non-`-pooler`) Neon PostgreSQL URL with `sslmode=require`. Blank = local SQLite |
| `MAX_VIDEO_DURATION_MINUTES` | Hard duration cap per job (default: `60`) |
| `MAX_UPLOAD_MB` | Hard upload size cap (default: `50`) |
| `ALLOW_PAID_USAGE` | Guards paid-tier models when `false` |
| `DAILY_GENERATION_LIMIT` / `DAILY_CHAT_LIMIT` | Per-user daily caps (exempted only for `NOTES_OWNER_USER_ID`) |
| `RESEND_API_KEY` / `RESET_EMAIL_FROM` / `PUBLIC_APP_URL` | Optional password recovery emails via Resend |

### 2. Install & Start

```powershell
# Windows (PowerShell)
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

```sh
# macOS / Linux
python3 -m venv .venv
source .venv/bin/activate
```

```sh
python -m pip install -r requirements.txt
npm ci --prefix frontend
npm run build --prefix frontend
python server.py
```

Open [NotesGen AI](http://localhost:8000), [API Docs](http://localhost:8000/docs), or [Health Check](http://localhost:8000/api/health). For frontend HMR, run `npm run dev --prefix frontend` in a second terminal ([Vite](http://localhost:5173) proxies `/api` to port `8000`).

**Docker alternative:** `docker compose up --build` (mounts `./data`, exposes port `8000`).

---

## Architecture

[server.py](server.py) starts FastAPI and serves the built React app. [main.py](main.py) runs the CLI pipeline. Both share the same Python core modules and **11** YAML prompt templates.

```mermaid
flowchart TD
    UI["React 19 + TypeScript PWA"] --> API["FastAPI Routes (39 endpoints)"]
    API --> Jobs["Job Manager & Checkpoints"]
    Jobs --> YT["YouTube Video / Captions"]
    Jobs --> Upload["FFmpeg + Groq Whisper"]
    YT --> Evidence["Timestamped Evidence"]
    Upload --> Evidence
    Evidence --> Check{"Educational?"}
    Check -->|Yes| Notes["LangGraph Outline & Chapter Pipeline"]
    Check -->|No| Stop["Explain Rejection"]
    Prompts["YAML Prompts (11 files)"] --> Notes
    Notes --> Quality["Schema, Loop & Repair Checks"]
    Quality --> DB[("Neon PostgreSQL or SQLite")]
    API --> Tutor["Lecture-Isolated Tutor"]
    UI -.->|"PNG <= 2 MB"| Vision["Gemini Vision Sketch Review"]
    Vision --> Tutor
    DB --> Retrieve["TF-IDF Retrieval"]
    Retrieve --> Tutor
    Prompts --> Tutor
```

### LangGraph Chapter Pipeline

Three deterministic **LangGraph** workflows (`lecture`, `chapters`, `tutor`) orchestrate generation using explicit Python rules—spending **0** tokens on routing:

```mermaid
flowchart TD
    A["Plan or restore outline"] --> B{"Unfinished chapter?"}
    B -->|Yes| C["Draft next chapter (stream)"]
    C -->|Loop detected| R1["Retry once (temp 0.45)"]
    R1 --> D
    C --> D{"Bilingual?"}
    D -->|Yes| E["Check & repair translations"]
    D -->|No| R{"Flagged blocks?"}
    E --> R
    R -->|Yes| P["Targeted repair batch"]
    R -->|No| F["Normalize & check diagrams"]
    P --> F
    F --> G["Save chapter checkpoint"]
    G --> B
    B -->|No| H["Assemble revision & practice"]
    H --> I["Evaluate & publish"]
```

For a deeper code walkthrough and offline practice lab, see [docs/learning.md](docs/learning.md).

---

## Folder Structure

```text
.
├── api/                         # FastAPI startup, schemas, deps, and 5 route modules
│   ├── app.py                   # App factory, CORS, SPA serving
│   ├── dependencies.py          # Auth dependencies
│   ├── schemas.py               # Request/response Pydantic models
│   └── routes/                  # auth, chats, jobs, library, tutor
├── core/
│   ├── config.py                # Env settings, model pools, limits, prompt_version
│   ├── ai/                      # gemini_video, notes_generator, live_notes, quality,
│   │                            # prompts, provider_router, note_schemas, evaluator
│   ├── db/                      # connection, postgres (psycopg), schema, chats,
│   │                            # library, users, user_usage, llm_usage
│   ├── graphs/                  # LangGraph workflows: lecture, sources, chapters, tutor
│   ├── jobs/                    # manager (checkpoints/resume) & cache
│   ├── media/                   # youtube_helper, audio_processor, transcriber, pdf_exporter
│   ├── rag/                     # isolated_engine & retrieval (TF-IDF)
│   └── security/                # auth, accounts, recovery, guardrail, rate_limiter
├── prompts/                     # 11 active YAML prompt templates
├── frontend/
│   ├── public/                  # Brand icons, site.webmanifest, example assets
│   ├── src/
│   │   ├── api/                 # Typed HTTP & SSE clients (auth, chats, jobs, library)
│   │   ├── components/
│   │   │   ├── auth/            # Login/Signup/Reset, StudyBuddy, DotLinesCanvas
│   │   │   ├── diagrams/        # FlowDiagram (roughjs), DiagramBlock (Mermaid), AsciiTreeDiagram, WebDiagrams
│   │   │   ├── generation/      # HeroInput, StudyQueueCard, GenerationProgress
│   │   │   ├── layout/          # Sidebar, TopNav, CommandPalette, UsageButton
│   │   │   ├── library/         # LibraryView
│   │   │   ├── notes/           # NotesViewer, ContentBlock, RichInlineText, Code/Formula/Source
│   │   │   ├── settings/        # ThemeSettings & OwnerUsage
│   │   │   └── study/           # WhiteboardPanel, StudyCompanion, TutorChat, RevisionView, PracticeView, VideoPlayer
│   │   ├── hooks/               # useActiveLecture, useJobStream, useThemePreferences, useWorkspaceSession
│   │   ├── styles/              # index.css (tokens & @media print), motion.css, auth.css
│   │   ├── utils/               # asciiTree, syntaxHighlight, whiteboard, studyQueue, flow, flowTheme, noteQuality, print
│   │   └── App.tsx              # App shell, 3-state split controller & Print Mode
│   └── tests/                   # 30 Node --experimental-strip-types unit tests
├── scripts/
│   └── migrate_postgres.py      # Optional SQLite -> PostgreSQL migration CLI
├── tests/                       # 104 pytest unit, integration & evaluation tests
├── docs/
│   ├── learning.md              # Architecture guide & offline lab
│   └── screenshots/             # 13 UI screenshots (excluded from Docker image)
├── .github/workflows/ci-cd.yml  # 4-stage CI/CD pipeline
├── Dockerfile                   # Multi-stage Node + Python container
├── compose.yaml                 # Local Docker Compose setup
├── main.py                      # CLI entry point
├── server.py                    # FastAPI / Uvicorn entry point
├── pyproject.toml               # Python project config
├── requirements.txt             # Synced Python dependencies
└── .env.example                 # Environment template
```

---

## Edit Prompts

All **11** YAML templates live in [prompts/](prompts/) and are loaded once per process by [core/ai/prompts.py](core/ai/prompts.py):

| File | Responsibility |
| --- | --- |
| [video.yml](prompts/video.yml) | Video evidence extraction, interval bounds, and JSON repair |
| [guardrail.yml](prompts/guardrail.yml) | Educational content classifier |
| [outline.yml](prompts/outline.yml) | Chapter transitions, subject hints, and timeline bounds |
| [chapter.yml](prompts/chapter.yml) | Teaching notes, cheat sheets, inline markup rules, and worked examples |
| [languages.yml](prompts/languages.yml) | English, Hinglish, and bilingual instructions |
| [subjects.yml](prompts/subjects.yml) | **8** subject profiles (`dsa`, `programming`, `mathematics`, `science_engineering`, `system_design_ai`, `lld`, `machine_learning`, `general_theory`) + DSA diagram playbook |
| [grounding.yml](prompts/grounding.yml) | Two-tier video grounding & concept attribution |
| [quality.yml](prompts/quality.yml) | Targeted block repair & loop retry prompt |
| [diagrams.yml](prompts/diagrams.yml) | Structured `flow` roles/groups/badges/`edgeLabels` & Mermaid rules |
| [structured.yml](prompts/structured.yml) | Raw JSON schema enforcement and syntax repair |
| [tutor.yml](prompts/tutor.yml) | Grounded doubt tutor instructions & timestamp citations |

Preserve `$name` / `${name}` placeholders verbatim (use `$$` for a literal `$`). After editing, run `python -m pytest tests/unit/test_prompts.py -q`, restart, and bump `prompt_version` in [core/config.py](core/config.py).

---

## Deploy on Render & Neon

1. Provision a **Neon PostgreSQL** project and copy the **direct** (non-`-pooler`) URL with `sslmode=require`.
2. Create a Render **Docker** web service using [Dockerfile](Dockerfile) with **1 instance / 1 worker** (background jobs run in-process).
3. Configure `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `GROQ_API_KEY`, and optional keys from [.env.example](.env.example).
4. Set Health Check Path to `/api/health` (supports both `GET` and `HEAD` with **0** DB or LLM calls). Verify `storage` returns `"postgresql"`.
5. *(Optional free uptime monitor)* Point **UptimeRobot** (`HTTP(s)`, 5-minute interval, `HEAD` or `GET`) at `https://<your-app>.onrender.com/api/health` to prevent free-tier spin-down without waking Neon Postgres.

### Optional SQLite -> PostgreSQL Import

```sh
python scripts/migrate_postgres.py /private/notesgen.db --check-source
python scripts/migrate_postgres.py /private/notesgen.db          # dry-run rollback
python scripts/migrate_postgres.py /private/notesgen.db --apply  # commit migration
```

---

## CI/CD Pipeline

[.github/workflows/ci-cd.yml](.github/workflows/ci-cd.yml) runs automatically on every push and PR to `main` (plus manual dispatch):

1. **Backend** — Python `3.13` + FFmpeg + full `pytest` suite (`104` tests).
2. **Frontend** — Node `22` + `30` Node unit tests + `tsc && vite build`.
3. **Docker** — Multi-stage [Dockerfile](Dockerfile) build verification with Buildx layer caching.
4. **Deploy** *(on `main` pushes / manual dispatch)* — Calls `RENDER_DEPLOY_HOOK_URL` and polls `$PUBLIC_APP_URL/api/health`.

To enable auto-deploy: turn **Auto-Deploy** **Off** in Render → copy the **Deploy Hook** URL → add GitHub Actions secret `RENDER_DEPLOY_HOOK_URL` (and optional `PUBLIC_APP_URL`).

---

## Tests

```sh
# Backend unit, integration & evaluation tests (104 collected)
python -m pytest tests/unit/ tests/evaluation/ -v
python -m pytest -q

# Frontend typecheck & production build
npm run build --prefix frontend

# Frontend unit tests (30 tests)
node --experimental-strip-types --test frontend/tests/*.test.mjs
```

The PostgreSQL round-trip test requires `NOTESGEN_TEST_DATABASE_URL` pointing to a **disposable test database**.

## License

MIT
