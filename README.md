<p align="center">
  <img src="frontend/public/favicon.svg" alt="NotesGen AI" width="72" height="72" />
</p>

<h1 align="center">NotesGen AI</h1>

<p align="center">
  Turn any YouTube lecture, playlist, or audio/video upload into structured, timestamped study notes with Excalidraw-style diagrams, revision checklists, 3D flashcards, practice MCQs, a grounded doubt tutor, and direct vector PDF export.
</p>

<p align="center">
  <a href="#key-features">Key Features</a> &middot;
  <a href="#interface-gallery">Screenshots</a> &middot;
  <a href="#run-locally">Run Locally</a> &middot;
  <a href="#architecture">Architecture</a> &middot;
  <a href="#folder-structure">Folder Structure</a> &middot;
  <a href="#edit-prompts">Edit Prompts</a> &middot;
  <a href="#deploy-on-render--neon">Deploy</a> &middot;
  <a href="#tests">Tests</a>
</p>

---

## Key Features

- **Multimodal Ingestion** — Process public YouTube lectures (direct Gemini video understanding or caption fallback), full YouTube playlists (queued sequentially), or uploaded audio/video files via FFmpeg + Groq Whisper.
- **3 Study Languages & 2 Depths** — Generate notes in **English**, **Hinglish**, or **Hinglish + English** (bilingual) as either **Detailed Study Notes** or compact **Cheat Sheets**.
- **Teaching-Grade Structured Notes** — Single-pass safe `<RichInlineText />` renderer (no `dangerouslySetInnerHTML`) turns `**bold**`, `` `token` `` pills, and `==key line==` highlights into scannable cards: **Problem Context**, **Instructor Analogies**, **Connected Worked Example** timelines with highlighted `Result:` footers, **Comparisons/Tables**, **KaTeX Formulas**, **Code Blocks**, **Warnings**, and deduplicated **Chapter Key Takeaways**.
- **Colorful Excalidraw-Style & Mermaid Diagrams** — Structured `flow` diagrams render with deterministic `roughjs` hand-drawn strokes, semantic engineering icons (`client`, `load_balancer`, `server`, `cache`, `database` cylinders, `object_storage`, `queue`, etc.), dashed architectural layer zones, pill-shaped edge labels, **Sketch | Clean** toggle, zoom, and **SVG / PNG** export. Also supports **Mermaid 12** (`flowchart`, `sequenceDiagram`, `classDiagram`, `stateDiagram-v2`, `erDiagram`, `xychart-beta`, `mindmap`, and `architecture-beta`) with `look: 'handDrawn'` and safe auto-injected class colors.
- **Calm 2-Pane Study Workspace** — Collapsible left chapter navigation with emerald progress rings, centered reading canvas (`Understand`, `Revise`, `Practice`, `Source`), compact inline video strip + floating PiP mini-player, floating bottom action pill, `Cmd+K` / `Ctrl+K` command palette, and **Obsidian Dark** + **Warm Editorial Light** themes (plus optional **Patrick Hand** handwritten typography).
- **Revise, Practice & Grounded Tutor** — Interactive **Key Points Checklist** with progress counter, **3D Flip Flashcards**, formula reference, graded **MCQ / short-answer Practice** bank with explanations and revision flags, searchable timestamped **Source** transcript, and a 3-tab slide-over **Study Companion** drawer (**Ask AI**, **Notes**, **Saved**) backed by lecture-isolated TF-IDF retrieval.
- **Direct Vector PDF Export** — Uses Print Mode + `@media print` CSS + `window.print()` to export the exact rendered Understand/Revise UI in **Warm Editorial Light** theme with crisp selectable text, pills, callouts, full unclipped SVG diagrams, optional chapter page breaks, and `NotesGen AI · <Title>` running footers.
- **Resumable Jobs & Production Persistence** — Background job runner with live SSE chapter drafts, DB-backed checkpoints for resuming interrupted lectures, multi-layer caching, rate limiting, circuit breakers, bcrypt + JWT auth, Resend password recovery, owner usage dashboard, and seamless **Neon PostgreSQL** (production) / **SQLite** (local) storage.

---

## Interface Gallery

All screenshots below were captured at `1440×900` against an isolated local demo database using sample lecture data. Click any image to view it at full size.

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

Requirements: **Python 3.11+** (pinned `3.13`), **Node.js 22.14+**, **npm**, and **FFmpeg** (for uploaded media transcription). Run commands from the repository root.

### 1. Configure Environment Variables

Copy [.env.example](.env.example) to `.env` and replace `JWT_SECRET` with a long random value. Leave unused keys blank.

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Direct YouTube video analysis and optional structured text generation |
| `GROQ_API_KEY` | Whisper transcription for uploads and default structured text provider |
| `NOTES_TEXT_PROVIDER` | `groq` by default; set `gemini` to prefer Gemini for structured notes (the other provider acts as fallback) |
| `YOUTUBE_DATA_API_KEY` | Optional YouTube metadata lookup for verifying duration |
| `DATABASE_URL` | PostgreSQL connection URL (direct non-pooler URL for Neon with `sslmode=require`). Leave blank locally for SQLite under `DATA_DIR`. |
| `ALLOW_PAID_USAGE` | Controls paid-tier API usage guardrails |
| `DAILY_GENERATION_LIMIT` / `DAILY_CHAT_LIMIT` | Per-user daily quotas (exempted only for `NOTES_OWNER_USER_ID`) |
| `RESEND_API_KEY` / `RESET_EMAIL_FROM` / `PUBLIC_APP_URL` | Optional password recovery emails via Resend |

### 2. Install and Start

```powershell
# PowerShell (Windows)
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
# (requirements.txt is synced from pyproject.toml + uv.lock; after dependency changes run:
#  uv export --no-hashes --no-dev -o requirements.txt)
npm ci --prefix frontend
npm run build --prefix frontend
python server.py
```

Open [NotesGen AI](http://localhost:8000), [API Docs](http://localhost:8000/docs), or [Health Check](http://localhost:8000/api/health). For live frontend HMR, run `npm run dev --prefix frontend` in a second terminal ([Vite](http://localhost:5173) proxies `/api` to port `8000`).

**Docker alternative** — After configuring `.env`, run `docker compose up --build`. [compose.yaml](compose.yaml) mounts `./data` and exposes port `8000`.

---

## Architecture

[server.py](server.py) starts FastAPI and serves the built React app. [main.py](main.py) runs the CLI pipeline. Both share the same Python core modules and YAML prompt catalog.

```mermaid
flowchart TD
    UI["React + Vite Workspace"] --> API["FastAPI Routes"]
    API --> Jobs["Job Manager & Checkpoints"]
    Jobs --> YT["YouTube Video / Captions"]
    Jobs --> Upload["FFmpeg + Groq Whisper"]
    YT --> Evidence["Timestamped Evidence"]
    Upload --> Evidence
    Evidence --> Check{"Educational?"}
    Check -->|Yes| Notes["LangGraph Outline & Chapter Pipeline"]
    Check -->|No| Stop["Explain Rejection"]
    Prompts["YAML Prompts (prompts/)"] --> Notes
    Notes --> Quality["Schema, Loop & Repair Checks"]
    Quality --> DB[("Neon PostgreSQL or SQLite")]
    API --> Tutor["Lecture-Isolated Tutor"]
    DB --> Retrieve["TF-IDF Retrieval"]
    Retrieve --> Tutor
    Prompts --> Tutor
```

### How LangGraph Runs a Lecture

NotesGen compiles three deterministic **LangGraph** workflows (`lecture`, `chapters`, `tutor`). Routing uses explicit rules in Python—zero tokens spent on orchestration:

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

- **Resumable checkpoints** — If chapter 3 of 8 stops, completed chapters and the outline stay saved in `job_checkpoints` so resuming restores right at chapter 3. Double-clicks or restarts re-attach cleanly to active/completed jobs.
- **Loop & quality protection** — `core/ai/live_notes.py` checks streaming JSON for repetition loops, logs `[LoopDetected]` snippets for diagnosis, clears the draft, and retries once at `temperature=0.45`. `core/ai/quality.py` strips accidental list prefixes (`Step 1:`, `1.`, `-`, `•`), checks measurements/diagrams, and batches flagged blocks into a single repair request.
- **Gemini schema compatibility** — Structured `FlowNode.edgeLabels` uses a typed `FlowEdgeLabel(target, label)` list (avoiding OpenAPI `additional_properties` errors on Gemini's REST endpoint), while the frontend supports both array and dict shapes.
- **Shared inline tokenizer** — Both TypeScript (`frontend/src/utils/noteQuality.ts`) and Python (`core/ai/quality.py`) run a deterministic single-pass recursive parser for `**bold**`, `` `code` ``, and `==highlight==`, normalizing legacy double-backtick echoes, preserving `x == y` / `2 * 3`, and dropping empty pills.

For a deeper code walkthrough and offline practice lab, see [docs/learning.md](docs/learning.md).

---

## Folder Structure

```text
.
├── api/                         # FastAPI startup, schemas, deps, and route modules
│   ├── app.py                   # App factory, CORS, health check, SPA serving
│   ├── dependencies.py          # Auth dependencies
│   ├── schemas.py               # API request/response Pydantic models
│   └── routes/                  # auth, chats, jobs, library, tutor
├── core/
│   ├── config.py                # Env settings, model pools, limits, prompt_version
│   ├── ai/                      # gemini_video, notes_generator, live_notes, quality,
│   │                            # prompts, provider_router, note_schemas, evaluator
│   ├── db/                      # connection, postgres (psycopg), schema, chats,
│   │                            # library, users, user_usage, llm_usage
│   ├── graphs/                  # LangGraph workflows: lecture, sources, chapters, tutor
│   ├── jobs/                    # manager (queue/checkpoints/resume) & cache
│   ├── media/                   # youtube_helper, audio_processor, transcriber, pdf_exporter
│   ├── rag/                     # isolated_engine & retrieval (TF-IDF)
│   └── security/                # auth, accounts, recovery, guardrail, rate_limiter
├── prompts/                     # 11 active YAML templates (chapter, diagrams, grounding,
│                                # guardrail, languages, outline, quality, structured,
│                                # subjects, tutor, video)
├── frontend/
│   ├── public/                  # Brand icons (favicon.svg, PNG sizes, webmanifest, examples/)
│   ├── src/
│   │   ├── api/                 # Typed HTTP & SSE clients
│   │   ├── components/
│   │   │   ├── auth/            # Login/Signup/Reset pages + StudyBuddy illustration
│   │   │   ├── diagrams/        # FlowDiagram (roughjs), DiagramBlock (Mermaid), WebDiagrams
│   │   │   ├── generation/      # HeroInput & GenerationProgress
│   │   │   ├── layout/          # Sidebar, TopNav, CommandPalette, UsageButton
│   │   │   ├── library/         # LibraryView (folders, bookmarks, revision, practice)
│   │   │   ├── notes/           # NotesViewer, ContentBlock, RichInlineText, Code/Formula/Source
│   │   │   ├── settings/        # ThemeSettings & OwnerUsage
│   │   │   └── study/           # StudyCompanion, TutorChat, WhiteboardPanel, RevisionView, PracticeView, VideoPlayer
│   │   ├── hooks/               # useActiveLecture, useJobStream, useThemePreferences, useWorkspaceSession
│   │   ├── styles/              # index.css (tokens & @media print), motion.css, auth.css
│   │   ├── utils/               # noteQuality, flow, flowTheme, diagram, print, study, etc.
│   │   └── App.tsx              # App shell & Print Mode controller
│   └── tests/                   # Node --experimental-strip-types unit tests
├── scripts/
│   └── migrate_postgres.py      # One-time SQLite → PostgreSQL import script
├── tests/                       # pytest unit, integration, and evaluation suites
├── docs/
│   ├── learning.md              # Architecture study guide & offline lab
│   └── screenshots/             # README UI screenshots (excluded from Docker image)
├── Dockerfile                   # Multi-stage Node 20 + Python 3.11 container
├── compose.yaml                 # Local Docker Compose setup
├── main.py                      # CLI entry point
├── server.py                    # FastAPI / Uvicorn entry point
├── pyproject.toml               # Python project config
├── requirements.txt             # Python dependencies
└── .env.example                 # Environment template
```

*(Leftover empty root `rag/` `__pycache__` directory has been removed; all RAG code lives under `core/rag/`.)*

---

## Edit Prompts

Each file in [prompts/](prompts/) maps template names to text and is loaded once per process by [core/ai/prompts.py](core/ai/prompts.py).

| File | Responsibility |
| --- | --- |
| [video.yml](prompts/video.yml) | Extract video evidence, interval bounds, and JSON repair |
| [guardrail.yml](prompts/guardrail.yml) | Educational content classifier |
| [outline.yml](prompts/outline.yml) | Chapter transitions, subject hints, and timeline bounds |
| [chapter.yml](prompts/chapter.yml) | Detailed teaching notes, cheat sheets, inline markup rules, and worked examples |
| [languages.yml](prompts/languages.yml) | English, Hinglish, and bilingual instructions |
| [subjects.yml](prompts/subjects.yml) | 8 subject profiles (`dsa`, `programming`, `mathematics`, `science_engineering`, `system_design_ai`, `lld`, `machine_learning`, `general_theory`) |
| [grounding.yml](prompts/grounding.yml) | Two-tier video grounding & concept teaching attribution |
| [quality.yml](prompts/quality.yml) | Targeted block repair & loop retry prompt |
| [diagrams.yml](prompts/diagrams.yml) | Structured `flow` roles/groups/badges/`edgeLabels` & Mermaid/`architecture-beta` rules |
| [structured.yml](prompts/structured.yml) | Raw JSON schema enforcement and syntax repair |
| [tutor.yml](prompts/tutor.yml) | Grounded doubt tutor instructions & citations |

Preserve `$name` / `${name}` placeholders verbatim (use `$$` for a literal dollar sign). After editing, run `python -m pytest tests/unit/test_prompts.py -q`, restart the server, and bump `prompt_version` in [core/config.py](core/config.py) to bypass older cached generations.

---

## Deploy on Render & Neon

1. Provision a **Neon PostgreSQL** project and copy the **direct** (non-`-pooler`) connection string with `sslmode=require`. The database role must be allowed to create the `notesgen_private` schema. *(The adapter explicitly rejects `-pooler.` URLs to keep advisory locks and transactions reliable.)*
2. Create a Render **Docker** web service using the root [Dockerfile](Dockerfile) with **1 instance / 1 worker process** (background jobs run inside the app process).
3. Configure `DATABASE_URL`, a stable `JWT_SECRET`, `GEMINI_API_KEY`, `GROQ_API_KEY`, and any optional settings from [.env.example](.env.example).
4. Set the health check path to `/api/health`. Verify `storage` reports `"postgresql"`.

### Password Recovery & Owner Dashboard

- **Password recovery** — Set `RESEND_API_KEY`, `RESET_EMAIL_FROM`, and `PUBLIC_APP_URL`. Verify `password_recovery_configured` at `/api/health`. Reset links expire after 15 minutes and are single-use.
- **Owner dashboard** — Set `NOTES_OWNER_USER_ID` to your Account ID (visible under **Settings → Account ID**) to exempt that account from daily caps while still tracking usage. Configure `GEMINI_MONTHLY_TOKEN_BUDGET`, `GROQ_MONTHLY_TOKEN_BUDGET`, and `GEMINI_DAILY_VIDEO_MINUTES` (default `480`) to track consumption under **Settings → Owner dashboard**.

### Optional SQLite → PostgreSQL Import

For an empty PostgreSQL database, skip this step. To import an existing SQLite database:

```sh
python scripts/migrate_postgres.py /private/notesgen.db --check-source
python scripts/migrate_postgres.py /private/notesgen.db          # dry-run rollback
python scripts/migrate_postgres.py /private/notesgen.db --apply  # commit migration
```

---

## CI/CD Pipeline

[.github/workflows/ci-cd.yml](.github/workflows/ci-cd.yml) runs automatically on every push and pull request to `main` (plus manual **Run workflow** dispatch):

1. **Backend job** — Python `3.13` + FFmpeg + full `pytest` suite (`unit`, `integration`, `evaluation`).
2. **Frontend job** — Node `22` + `node --experimental-strip-types --test` + `tsc && vite build`.
3. **Docker job** — Verifies the multi-stage production [Dockerfile](Dockerfile) builds cleanly with Buildx layer caching.
4. **Deploy job** *(on `main` pushes / manual dispatch only)* — Calls your Render Deploy Hook (`RENDER_DEPLOY_HOOK_URL`) after all checks pass, then optionally polls `$PUBLIC_APP_URL/api/health`.

To enable automatic deploys:
1. In **Render Dashboard → your web service → Settings → Build & Deploy**, set **Auto-Deploy** to **Off** (so broken commits never deploy) and copy the **Deploy Hook** URL.
2. In **GitHub → Settings → Secrets and variables → Actions**, add:
   - Secret `RENDER_DEPLOY_HOOK_URL` (required for auto-deploy)
   - Secret or Variable `PUBLIC_APP_URL` (optional, e.g., `https://your-app.onrender.com`, for post-deploy health polling)

## Tests

```sh
# Backend unit, integration & evaluation tests
python -m pytest tests/unit/ tests/evaluation/ -v
python -m pytest -q

# Frontend typecheck & production build
npm run build --prefix frontend

# Frontend unit tests
node --experimental-strip-types --test frontend/tests/*.test.mjs
```

The PostgreSQL round-trip test requires `NOTESGEN_TEST_DATABASE_URL` pointing to a **disposable test database**.

## License

MIT
