# NotesGen AI

Turn a YouTube lecture, playlist, or media upload into timestamped study notes. Choose **English**, **Hinglish**, or **Hinglish + English**, then switch between detailed explanations, revision, and practice.

[Run locally](#run-locally) · [Architecture](#architecture) · [Edit prompts](#edit-prompts) · [Deploy on Render](#deploy-on-render) · [Tests](#tests)

## Interface

| Start a lecture or resume studying | Sign in or recover an account |
| --- | --- |
| [![NotesGen home with the lecture input and recent subjects](docs/screenshots/home.png)](docs/screenshots/home.png) | [![Login form with the animated study companion](docs/screenshots/login.png)](docs/screenshots/login.png) |

Screenshots use sample data. Select either image to view it at full size.

- **Capture** a lecture from a link or file. Follow generation progress and read chapter drafts as they arrive.
- **Understand** a concept with examples, flow diagrams, code and formulas. Jump back to the corresponding video timestamp.
- **Ask** the tutor about the current lecture. It retrieves relevant passages from that lecture to answer the question.
- **Review** saved lectures by subject and language, bookmark concepts, write personal notes, practice questions and export a PDF.

## Run locally

Use Python 3.11 or later (the project pins 3.13), Node.js 22.14 or later, npm and FFmpeg for uploads. Run commands from the repository root.

### 1. Configure the environment

Copy [.env.example](.env.example) to `.env` if you don't already have one. Replace the placeholder `JWT_SECRET` with a long random value. Keep secrets on the server and leave unused API keys blank.

| Setting | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Direct YouTube video analysis and optional text generation |
| `GROQ_API_KEY` | Whisper transcription for uploads and preferred text generation |
| `NOTES_TEXT_PROVIDER` | `groq` by default. Set `gemini` to try it first for structured notes. The other configured provider can retry failed requests. |
| `YOUTUBE_DATA_API_KEY` | Optional YouTube metadata for checking video duration |
| `DATABASE_URL` | Full PostgreSQL storage. Leave blank locally for SQLite under `DATA_DIR`. |

Set both provider keys to exercise all input types. For direct YouTube analysis with one provider, set the Gemini key. When direct analysis is unavailable, generation depends on accessible captions or another usable source.

### 2. Install and start

In PowerShell, create and activate the environment.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

On macOS or Linux use `python3 -m venv .venv` followed by `source .venv/bin/activate`. Then run the same commands on either platform.

```sh
python -m pip install -r requirements.txt
npm ci --prefix frontend
npm run build --prefix frontend
python server.py
```

Open [NotesGen](http://localhost:8000), [API docs](http://localhost:8000/docs) or the [health check](http://localhost:8000/api/health). For live UI edits, keep the API running and start `npm run dev --prefix frontend` in another terminal. [Vite](http://localhost:5173) proxies `/api` to port 8000.

**Docker alternative** — After configuring `.env`, run `docker compose up --build`. [Compose](compose.yaml) mounts `./data` and serves the app on port 8000.

## Architecture

[server.py](server.py) starts FastAPI and serves the built React app. [main.py](main.py) runs the command-line pipeline. Both use the same Python modules and YAML prompts.

```mermaid
flowchart TD
    UI["React workspace"] --> API["FastAPI routes"]
    API --> Jobs["Generation jobs"]
    Jobs --> YT["YouTube video or captions"]
    Jobs --> Upload["FFmpeg and Groq Whisper"]
    YT --> Evidence["Timestamped evidence"]
    Upload --> Evidence
    Evidence --> Check{"Educational content?"}
    Check -->|Yes| Notes["Outline and chapter generation"]
    Check -->|No| Stop["Explain why generation stopped"]
    Prompts["YAML prompts"] --> Notes
    Notes --> Validate["Check structure and timestamps"]
    Validate --> DB[("PostgreSQL or SQLite")]
    API --> Tutor["Lecture tutor"]
    DB --> Retrieve["Retrieve relevant passages"]
    Retrieve --> Tutor
    Prompts --> Tutor
```

### Where to make changes

| Directory | Responsibility |
| --- | --- |
| [api/](api/) | App startup, request schemas, dependencies and routes for auth, jobs, library, chat and tutoring |
| [core/media/](core/media/) | YouTube metadata and captions, upload processing and transcription |
| [core/jobs/](core/jobs/) | Background work, progress, checkpoints and cached results |
| [core/ai/](core/ai/) | Provider calls, video analysis, note generation, output schemas and evaluation |
| [prompts/](prompts/) | Model instructions and message templates, grouped by task |
| [core/rag/](core/rag/) | Lecture-specific retrieval and tutor responses |
| [core/security/](core/security/) | Accounts, password recovery and content checks |
| [core/db/](core/db/) | Storage initialization, database operations and PostgreSQL migration |
| [core/config.py](core/config.py) | Server settings, model choices, limits and storage paths |
| [frontend/src/](frontend/src/) | React entry point, app state, API client, hooks, shared types and utilities |
| [tests/](tests/) and [frontend/tests/](frontend/tests/) | Backend unit and integration tests, browser-independent frontend tests |
| [docs/screenshots/](docs/screenshots/) | README images excluded from the Docker build |

Start in [App.tsx](frontend/src/App.tsx) for page navigation. The [component folders](frontend/src/components/) follow the user journey. `auth` and `layout` handle sign-in and navigation, `generation` and `library` handle creating and finding lectures, `notes` and `diagrams` display content, `study` contains revision, practice and chat, and `settings` contains appearance and owner usage.

## Edit prompts

Each file in [prompts/](prompts/) is a mapping of template names to text. [The loader](core/ai/prompts.py) reads the files once per process. Python selects the template, supplies runtime data and validates the model response.

| File | What to edit |
| --- | --- |
| [video.yml](prompts/video.yml) | Extract video evidence, select a time interval and repair invalid output |
| [guardrail.yml](prompts/guardrail.yml) | Classify educational content |
| [outline.yml](prompts/outline.yml) | Identify topics, subject hints and time limits |
| [chapter.yml](prompts/chapter.yml) | Write detailed notes or cheat sheets, avoid repeated topics and repair missing translations |
| [languages.yml](prompts/languages.yml) | English, Hinglish and bilingual instructions |
| [subjects.yml](prompts/subjects.yml) | Subject-specific teaching rules for six categories |
| [diagrams.yml](prompts/diagrams.yml) | Decide when a flow helps and define diagram structure |
| [structured.yml](prompts/structured.yml) | Enforce JSON schemas and repair malformed output |
| [tutor.yml](prompts/tutor.yml) | Ground answers in the active lecture and conversation history |

For example, to change how the tutor handles follow-up questions, edit `system` in `tutor.yml`. Keep its placeholders intact. Use `$name` for a field, `${name}` next to letters and `$$` for one literal dollar sign. JSON braces need no escaping. Values are substituted once, so a lecture containing `$name` stays intact.

After editing, run `python -m pytest tests/unit/test_prompts.py -q` and restart the server. When changing generated content, increment `prompt_version` in [core/config.py](core/config.py) so new requests bypass older cached results. Existing saved notes stay unchanged.

## Deploy on Render

1. Create a Docker web service using the root [Dockerfile](Dockerfile). Use one instance with one server process because the job runner lives inside the app.
2. Set `DATABASE_URL` to a direct PostgreSQL connection URL using `sslmode=require`. Use the internal URL when available. The database role needs permission to create the `notesgen_private` schema. Keep `JWT_SECRET` stable across deploys.
3. Add the provider settings from the local setup. Review `ALLOW_PAID_USAGE`, `DAILY_GENERATION_LIMIT`, `DAILY_CHAT_LIMIT` and `MAX_UPLOAD_MB` in [.env.example](.env.example).
4. Set the health check to `/api/health`. After deployment, verify `storage` is `postgresql`. Create a test account and lecture, restart the service and confirm both persist.

Render requires full database storage. `ACCOUNT_DATABASE_URL` only supports legacy accounts. If upgrading from that setting, use the same database for `DATABASE_URL` and verify existing logins before removing the old setting.

### Password recovery

Set `RESEND_API_KEY`, `RESET_EMAIL_FROM` with a verified sender, and `PUBLIC_APP_URL` to your public HTTPS origin. Check `password_recovery_configured` at `/api/health`. This checks configuration only. Test delivery through **Forgot password?** using a test account. Only the newest link works, expires after 15 minutes and can be used once.

### Owner dashboard

Set `NOTES_OWNER_USER_ID` to the owner's account ID. Configure `GEMINI_MONTHLY_TOKEN_BUDGET` and `GROQ_MONTHLY_TOKEN_BUDGET` to compare recorded usage against monthly targets. Remaining tokens are estimates against those targets. Check each provider for actual quotas and charges.

### Optional SQLite import

Skip this section for an empty PostgreSQL database. For an existing installation, stop writes, finish pending uploads and take a consistent backup of the source database outside the repository. Use the SQLite backup API if WAL is active. Set `DATABASE_URL` privately in the migration environment.

```sh
python -m core.db.migrate_postgres /private/notesgen.db --check-source
python -m core.db.migrate_postgres /private/notesgen.db
```

The second command rehearses the import and rolls it back. Verify counts and resolve conflicts before running `python -m core.db.migrate_postgres /private/notesgen.db --apply`. Keep the backup until you have checked account access, saved notes and tutor responses after a restart.

## Tests

Run these from the repository root with the Python environment active and frontend dependencies installed.

```sh
python -m pip install pytest httpx
python -m pytest -q
npm run build --prefix frontend
cd frontend
node --experimental-strip-types --test tests/*.test.mjs
```

The PostgreSQL round-trip test requires `NOTESGEN_TEST_DATABASE_URL` pointing to a **disposable test database**. Keep production credentials out of the test environment.

## License

MIT
