# NotesGen AI

Turn a YouTube lecture, playlist, or media upload into timestamped study notes. Choose **English**, **Hinglish**, or **Hinglish + English**, then switch between detailed explanations, revision, and practice.

[Run locally](#run-locally) · [Architecture](#architecture) / [Learn LangGraph](#how-langgraph-runs-a-lecture) · [Edit prompts](#edit-prompts) · [Deploy on Render](#deploy-on-render) · [Tests](#tests)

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

### How LangGraph runs a lecture

**LangChain** supplies model clients, messages and text-processing utilities. **LangGraph** decides which Python function runs next. NotesGen compiles three graphs, one each for lectures, chapters and tutor questions. Each request gets its own data. The graphs use explicit rules for routing, so choosing the next step costs no model tokens.

| Term | Example in NotesGen |
| --- | --- |
| Node | A Python function such as `captions` that performs one task |
| State | Small values used to route work, such as `cache_hit`, `attempt` and the current chapter `index` |
| Context | An object for this run containing the transcript, draft, callbacks and other data the nodes need |
| Edge | A fixed transition, such as metadata lookup followed by a cache check |
| Conditional edge | A function that chooses the next node, such as `select_evidence` |
| Checkpoint | A database record that lets a web job recover after interruption |

#### Follow one request

A student requests bilingual notes for a 33:14 lecture. Suppose Gemini times out on the first call and captions are available.

1. [The worker](core/jobs/manager.py) claims the queued job. [The lecture graph](core/graphs/lecture.py) chooses YouTube or upload. The CLI uses the same graph without saving a web job.
2. [Source nodes](core/graphs/sources.py) check metadata and caches. A valid notes hit goes straight to evaluation. A matching evidence hit skips extraction. Uploaded files bypass the shared YouTube cache.
3. With a verified runtime, the first Gemini attempt can extract visual details. On failure the graph tries captions before another video model. In this example captions succeed, so the retry is skipped. When runtime is unknown, only captions are tried.
4. The educational check can stop the graph before any chapter calls. Accepted evidence goes to [the chapter graph](core/graphs/chapters.py). The outline is bounded by the source, so a proposed chapter starting at 49:15 cannot enter a verified 33:14 lecture.
5. Each chapter uses its evidence and the topics already covered. Bilingual runs check for missing English text. Visual processing keeps usable diagrams and can request one extra flow per chapter. After validation the worker saves progress.
6. Revision and practice items are assembled from the chapters. The lecture graph checks structure, coverage and timestamps before publishing. These checks cannot guarantee that every generated claim is accurate.

```mermaid
flowchart TD
    A["Plan or restore outline"] --> B{"Unfinished chapter?"}
    B -->|Yes| C["Draft next chapter"]
    C --> D{"Bilingual?"}
    D -->|Yes| E["Check and repair translations"]
    D -->|No| R{"Flagged blocks?"}
    E --> R
    R -->|Yes| P["One targeted repair batch"]
    R -->|No| F["Check diagrams"]
    P --> F
    F --> G["Normalize and save chapter"]
    G --> B
    B -->|No| H["Assemble revision and practice"]
    H --> I["Return document for evaluation"]
```

**Quality checks** — Notes use short explanations, bullets, worked examples and diagrams selected for the concept. If a chapter stream starts looping, the app clears the draft and retries that chapter once. [The review step](core/ai/quality.py) checks prose length, repeated material, direct quotes, selected measurements and diagram structure. Flagged blocks share one repair request with the relevant lecture excerpt. Invalid replacements are dropped. If no usable explanation remains, generation stops rather than saving an empty chapter. These checks cannot verify every factual claim.

Previously saved lectures keep their original data. The reader collapses obvious repeated prose behind **View original**. Regenerate a lecture to apply the new prompts. The cache version has changed so previous generated results cannot override new notes.

**Recovery example** — If chapter 4 of 8 fails, the web job can retain the evidence, outline and first three chapters. On resume, a matching plan restores `index = 3`. The next draft is chapter 4 because Python counts from zero. An incompatible plan is rebuilt. The existing application database owns recovery. There is no separate LangGraph checkpoint database or external graph server.

**Tutor** — [The tutor graph](core/graphs/tutor.py) screens the question, retrieves relevant passages from the authorized lecture and starts an answer only if retrieval finds support. The caller consumes the response stream directly.

**Try it offline** — Run `python -m pytest tests/integration/test_graphs.py -q` after installing the test dependencies. The tests exercise real graph transitions with simulated provider responses.

### Where to make changes

| Directory | Responsibility |
| --- | --- |
| [api/](api/) | App startup, request schemas, dependencies and routes for auth, jobs, library, chat and tutoring |
| [core/media/](core/media/) | YouTube metadata and captions, upload processing and transcription |
| [core/graphs/](core/graphs/) | LangGraph routing for sources, lecture generation, chapters and tutor questions |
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
| [subjects.yml](prompts/subjects.yml) | Eight subject profiles including low-level design and machine learning |
| [grounding.yml](prompts/grounding.yml) | Lecture evidence, uncertainty and attribution of examples |
| [quality.yml](prompts/quality.yml) | Targeted block repair and bounded retry after a repetition loop |
| [diagrams.yml](prompts/diagrams.yml) | Select structured flows, UML, sequence, state, relationship diagrams, graphs or data charts |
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

Set `NOTES_OWNER_USER_ID` to the owner's account ID from Workspace Settings. This account can generate lectures and ask tutor questions without daily caps. Its usage is still recorded. Other accounts keep `DAILY_GENERATION_LIMIT` and `DAILY_CHAT_LIMIT`. The circular icon in the top bar shows remaining lecture capacity. Select it to see both daily counts and queued work. Daily counters reset at 00:00 UTC. Job concurrency, file and duration limits, and provider restrictions still apply to everyone. Configure `GEMINI_MONTHLY_TOKEN_BUDGET` and `GROQ_MONTHLY_TOKEN_BUDGET` to compare recorded usage against monthly targets. Remaining tokens are estimates against those targets. Check each provider for actual quotas and charges.

Open **Settings → Owner dashboard** to see today's estimated Gemini YouTube usage across all users. The daily meter compares video time against `GEMINI_DAILY_VIDEO_MINUTES` (default 480). The counter starts at deployment and resets at midnight UTC (05:30 IST). It counts the requested duration of each direct video request that returns a response, even if the response needs repair. Clips count only their selected interval. Cached results, caption retrieval, uploads, failed requests without a response and text-only repairs add no video time. Usage outside this app and provider-side charges for timeouts may differ. This meter does not enforce a quota or change `DAILY_GENERATION_LIMIT`.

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
