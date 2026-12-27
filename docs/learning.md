# NotesGen AI · Build it back from memory

Start with one question. When you press **Generate Notes**, what comes back first?

A job record. The browser uses its ID to follow work in progress. Once the job succeeds, the browser uses a different ID, the chat ID, to open the saved lecture. This distinction explains why the app needs a job manager, progress stream and library.

Use this guide beside the repository. For each lesson, predict the output, type the small example, change one input, then find the equivalent function in the app. Close the code and explain the decision in your own words. The examples are teaching versions. Sections A–E build one runnable exercise at the end.

## 1 · Follow a real request

Imagine a 33:14 caching lecture in English. The following IDs and contents are illustrative.

| Moment | Data you can see | Who owns the next decision? |
|---|---|---|
| Click | URL, language, style, optional time range | React builds the request |
| POST `/api/jobs/youtube` | JSON body plus bearer token | FastAPI checks identity and input |
| Response | `{"id":"j7","status":"QUEUED"}` (abridged) | The job manager schedules work |
| GET `/api/jobs/j7/stream` | Status changes, chapter counts and draft text | React updates the progress screen |
| Completion | `{"id":"j7","status":"COMPLETED","chat_id":"c9"}` | React opens lecture c9 |
| Ask “Why does a cache miss cost more?” | A question and the selected lecture | The tutor retrieves supporting passages |

The browser and worker operate concurrently. Read each branch separately.

```mermaid
flowchart TD
    A[React form] --> B[FastAPI route]
    B --> C{Accept job?}
    C -->|No| D[Return error]
    C -->|Yes| E[Save queued job]
    E --> F[Browser follows job ID]
    E --> G[Worker claims job]
    G --> H[Lecture workflow]
    H --> I[Save lecture and finish job]
    H --> J[Record failure or partial work]
    F --> K{Latest status}
    K -->|In progress| F
    K -->|Completed| L[Open saved chat]
    K -->|Failed or partial| M[Show recovery options]
```

**Trace it yourself.** In the browser's Network panel, filter by `jobs`. When you next generate a lecture, inspect the POST payload, its response ID, the stream and the final chat ID. A real run can use quota. Keep authorization headers private. Use the offline lab below for repeat practice.

## 2 · The request boundary

Read [HeroInput](../frontend/src/components/generation/HeroInput.tsx), [job actions](../frontend/src/api/jobs.ts), [HTTP client](../frontend/src/api/client.ts), [request models](../api/schemas.py), then [job routes](../api/routes/jobs.py). Search for `startYouTubeJob` and `api_create_youtube_job`.

React state remembers what the user selected. A click handler sends the data. A TypeScript type helps the developer catch mistakes before running the app. A browser can still send arbitrary JSON, so the backend checks it again.

```ts
type Job = { id: string; status: string; chat_id?: string | null }

async function start(url: string, token: string): Promise<Job> {
  const response = await fetch("/api/jobs/youtube", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ url, language: "english", style: "detailed" })
  })
  if (!response.ok) throw new Error(await response.text())
  return response.json()
}
```

`await` pauses this function until the response arrives. The response can arrive while the lecture is still being processed. The shared client in the app supplies the API prefix and credentials so each button can reuse the same code.

Here is the central pattern from the Python route, with secondary options omitted.

```python
class GenerateNotesRequest(BaseModel):
    url: str
    language: str = "english"
    style: str = "detailed"

@router.post("/api/jobs/youtube")
def api_create_youtube_job(
    req: GenerateNotesRequest,
    current_user: dict = Depends(get_current_user),
):
    return _enqueue_youtube_or_raise(current_user["id"], req, run_async=True)
```

| FastAPI | Spring Boot memory aid | Purpose |
|---|---|---|
| `@router.post` | `@PostMapping` | Match HTTP method and path |
| `BaseModel` parameter | `@Valid @RequestBody` DTO | Parse JSON and check field types |
| `Depends(get_current_user)` | Authenticated principal resolver | Supply the caller on this request |
| Job manager | Service | Decide whether work may start |
| Database helpers | Repository | Read and write records |

Test three predictions with a valid session. Missing `url` fails request validation. `"url":"hello"` passes the string check and fails the YouTube-specific check later. Omitting `language` gives `english`. Authentication and validation are separate concerns.

**Explain aloud.** “Form se URL aata hai, user ID verified session se aati hai. Server job ID deta hai, aur UI us ID se progress dekhti hai.”

## 3 · Identity and ownership

Read [auth routes](../api/routes/auth.py), [dependency](../api/dependencies.py), [account logic](../core/security/accounts.py), [auth helpers](../core/security/auth.py) and [recovery](../core/security/recovery.py).

- Registration checks the password rules and stores a bcrypt hash. Login checks a supplied password against that hash.
- Login issues a signed JWT. The client stores the token and attaches it to later requests. The dependency verifies it and resolves the user.
- Authentication answers “Who are you?” Authorization asks “Does this lecture belong to you?” A valid login alone cannot answer the second question.
- Forgot password uses a separate reset token and email delivery through Resend. Trace request, send, token verification and password update separately when debugging.

Reusable ownership query, using the app's database helper placeholder style:

```python
row = conn.execute(
    "SELECT * FROM generation_jobs WHERE id = ? AND user_id = ?",
    (job_id, current_user["id"]),
).fetchone()
```

If Alice supplies Bob's job ID, the pair does not match. Apply the same rule when reading progress, cancelling work or opening a saved lecture. The browser supplies the resource ID. The backend supplies the verified user ID.

## 4 · Background work and persistence

Read [manager](../core/jobs/manager.py) in this order: `enqueue_youtube_job`, `_run_job`, `_fail_job`, `_resume_plan`. Then open [chat persistence](../core/db/chats.py) and [schema](../core/db/schema.py).

1. Normalize the source. Check for a matching active job, account limits and capacity. A double-click should avoid starting the same expensive work twice.
2. Persist a queued row. A playlist holds later items in `WAITING`. A thread pool runs background work inside the server process.
3. Claim the job with one conditional update. Only a worker that changed a row proceeds.
4. Save progress and completed chapters as work advances. Check cancellation between stages.
5. Publish the lecture, usage record and successful job status in one transaction. A transaction commits the group together or rolls it back.

```python
def claim(conn, job_id):
    result = conn.execute(
        "UPDATE generation_jobs SET status = 'VALIDATING' "
        "WHERE id = ? AND status = 'QUEUED'",
        (job_id,),
    )
    return result.rowcount == 1
```

**Dry run.** Worker A updates j7 and commits. Worker B tries the same statement. The row now says `VALIDATING` so B changes zero rows. Reading the status first and later updating unconditionally would let both workers decide to proceed.

**Crash after chapter 3 of 8.** The thread disappears. The database can retain the saved plan and three completed chapters. Recovery can use a compatible checkpoint to resume. A partial live draft may be lost. A checkpoint belongs to this job. A cache entry lets a compatible request reuse work. A saved chat is the user's study material.

[Connection](../core/db/connection.py) and [Postgres adapter](../core/db/postgres.py) support SQLite locally and PostgreSQL via psycopg with `DATABASE_URL`. Local SQLite writes a file. The deployed database lives separately from the web container, which is why replacing the container can preserve accounts. The query examples here use the repository's interface. Direct psycopg code uses `%s` placeholders.

## 5 · Evidence before explanations

Open [lecture graph](../core/graphs/lecture.py) at `_compile`, then [source decisions](../core/graphs/sources.py). A graph is a set of functions connected by rules. Start with the edges to understand possible routes before reading provider code.

```mermaid
flowchart TD
    A{Source} -->|YouTube| B[Metadata and range]
    A -->|Upload| C[FFmpeg and Whisper]
    B --> D{Cache lookup}
    D -->|Completed notes| H[Evaluate document]
    D -->|Evidence| E[Educational check]
    D -->|Miss| F[Video or captions]
    F -->|Available| E
    F -->|Exhausted| X[Stop with source error]
    C --> E
    E -->|Approved| G[Chapter workflow]
    E -->|Rejected| Y[Stop]
    G --> H
    H -->|Pass| I[Publish]
```

- **Metadata** describes the video. **Evidence** describes what was said or shown. A title alone is insufficient to write notes.
- With verified runtime, [Gemini video analysis](../core/ai/gemini_video.py) can capture visual and spoken material. The source logic can try captions and alternate video attempts. Unknown runtime takes the captions path. [YouTube helper](../core/media/youtube_helper.py) handles source details.
- Uploaded media goes through [audio processing](../core/media/audio_processor.py) and [transcription](../core/media/transcriber.py). FFmpeg prepares audio and Whisper converts speech to text. An audio transcript can miss a diagram visible only on screen.
- A [guardrail](../core/security/guardrail.py) checks whether the material fits the educational use case. It is separate from the final document checks.
- The [cache key](../core/jobs/cache.py) must distinguish input identity, selected range, language, style and generation versions where relevant. A different language may reuse evidence while needing fresh notes.

**Timestamp exercise.** Runtime 33:14 equals `33 * 60 + 14 = 1994` seconds. A chapter starting at 49:15 equals 2955. Reject that start. Moving it to the last second would still leave an unsupported chapter. Even a valid time such as 12:00 needs evidence that the topic was discussed there.

## 6 · How chapter generation works

Read [chapter graph](../core/graphs/chapters.py), [generator](../core/ai/notes_generator.py), [document types](../core/ai/note_schemas.py) and [prompt loader](../core/ai/prompts.py).

| Concept | Job in this project |
|---|---|
| LLM | Produces an explanation from supplied evidence and instructions |
| LangChain | Provides reusable model interfaces, messages, document and splitting utilities |
| LangGraph | Chooses the next function, including loops, rejection and retry paths |
| Pydantic | Checks that returned fields match a declared structure |
| YAML prompts | Store editable instructions separately from Python control flow |
| State | Small routing values such as `needs_repair` |
| Runtime context | Per-run objects such as evidence, accumulated chapters and callbacks |

**Walk through chapter 2.** Suppose chapter 1 defined a cache and chapter 2 explains cache misses.

1. `plan` creates or restores the outline. The outline determines which evidence belongs to chapter 2.
2. `draft` sends relevant evidence and recent concept titles to the text model. This reduces repeated explanations and input tokens. A repetition failure can retry this chapter once.
3. `bilingual` handles English plus Hinglish when requested. A normal English draft goes straight to review.
4. `review` runs [local quality checks](../core/ai/quality.py). If a passage needs work, `repair` targets the problem. A passing draft skips that extra model call.
5. `visuals` prepares diagrams. `checkpoint` saves progress and routes to the next chapter. After the final chapter, `study` assembles revision and practice material.
6. The outer graph runs the [evaluator](../core/ai/evaluator.py). Structure, coverage and timeline checks catch many errors. A fluent false statement can still pass.

Read [outline instructions](../prompts/outline.yml), [chapter instructions](../prompts/chapter.yml) and [visual instructions](../prompts/diagrams.yml). Try writing a tiny prompt yourself before reading the full versions.

```python
from string import Template

prompt = Template(
    "Use only this evidence: $evidence\n"
    "Give two beginner-friendly points. If unsupported, say so."
)
print(prompt.substitute(evidence="A miss requires a lookup in the backing store."))
```

Try replacing “backing store” with “database” when the source says nothing about the storage technology. That extra specificity is a potential hallucination. Prompt wording guides the model. A schema checks shape. Checking the source establishes whether a claim is supported.

## 7 · How the screen updates

Read [job stream hook](../frontend/src/hooks/useJobStream.ts), [live drafts](../core/ai/live_notes.py), [active lecture](../frontend/src/hooks/useActiveLecture.ts) and [app shell](../frontend/src/App.tsx).

Server-sent events (SSE) send a sequence of messages in one HTTP response. A blank line ends an event. The following miniature encoder illustrates the wire format.

```python
import json

def events(updates):
    for update in updates:
        yield "data: " + json.dumps(update) + "\n\n"

print(next(events([{"completed_chapters": 2}])))
```

`yield` delivers one item and suspends the function. FastAPI can wrap an iterator in `StreamingResponse` with media type `text/event-stream`. A network read may contain half an event or multiple events. The client buffers until it sees a complete event.

- The job endpoint checks for changed snapshots. Draft text is extracted from unfinished model output. Seeing words appear does not mean each token was saved.
- The React hook follows the job using authenticated fetch. Cleanup stops listening when the view changes. Cancelling the server job requires a separate request. Polling can recover the latest persisted status after a connection problem.
- [NotesViewer](../frontend/src/components/notes/NotesViewer.tsx) and [ContentBlock](../frontend/src/components/notes/ContentBlock.tsx) map typed blocks to UI. Inspect [DiagramBlock](../frontend/src/components/diagrams/DiagramBlock.tsx) and [FlowDiagram](../frontend/src/components/diagrams/FlowDiagram.tsx) for Mermaid diagrams and custom flows. Formulas use KaTeX. [PDF export](../core/media/pdf_exporter.py) uses a separate rendering path.
- The [library routes](../api/routes/library.py) and [chat routes](../api/routes/chats.py) connect stored material to the workspace. Follow one bookmark from the UI to its saved record as an exercise.

## 8 · How the doubt tutor finds an answer

Open the [tutor route](../api/routes/tutor.py), [tutor graph](../core/graphs/tutor.py), [lecture engine](../core/rag/isolated_engine.py) and [retrieval scorer](../core/rag/retrieval.py).

Retrieval-augmented generation (RAG) means finding relevant material first, then supplying it to the answer model. Generating lecture notes and answering a follow-up use different workflows.

1. Screen the question. Disallowed input stops early.
2. Load material for the selected lecture and split long text into passages. Recent conversation can help interpret a short follow-up.
3. TF-IDF gives weight to words that distinguish one passage from others. The app also considers two-word phrases, titles and timestamps. It ranks and deduplicates results, selecting up to six.
4. No supporting passage means the graph can return a no-match response without an answer call. With support, the model uses the evidence and can stream the answer.

**Why this matters.** “Cache miss” can match a passage with those exact words. “What if the requested data isn't there?” may express the same idea with little word overlap. Lexical retrieval has that limitation. This implementation does not require an embedding service or external vector database.

## 9 · Cost, reliability and startup

- [Provider routing](../core/ai/provider_router.py) separates video understanding from text generation. Gemini can analyze the video. Groq can draft from extracted text, with routing and fallback controlled by configuration. Reusing evidence avoids sending the same video repeatedly.
- [Usage](../core/db/user_usage.py) tracks app actions. [Model usage](../core/db/llm_usage.py) tracks model consumption. One lecture can require several calls. A cache hit can avoid calls. A failed draft can still cost tokens. The owner exemption for app daily counts does not change a provider's quota.
- [Configuration](../core/config.py) supplies defaults and environment overrides. [Rate limiting](../core/security/rate_limiter.py) paces calls. Backoff increases the delay between retries, jitter varies it, and a circuit breaker pauses attempts after repeated failures.
- [Dockerfile](../Dockerfile) builds the React bundle with Node and packages it with the Python backend. [server.py](../server.py) launches Uvicorn. [FastAPI startup](../api/app.py) initializes persistence, checks configuration, recovers jobs, mounts routes and serves the frontend. [main.py](../main.py) is a separate CLI entry point sharing lecture processing.
- Use [workflow tests](../tests/integration/test_graphs.py), [stream tests](../tests/integration/test_streaming.py) and [limit tests](../tests/integration/test_lecture_limits.py) as examples. Read each test as setup, action, expected result. A fake provider helps test routing predictably. It cannot measure real model accuracy.

## Offline lab · Write one small NotesGen by hand

Type A–E in order into one scratch file named `practice.py` outside the application packages. Run it with the project's Python environment. From the repository root in PowerShell, use `.\.venv\Scripts\python.exe .\practice.py` if you placed it there. No database credentials, model calls, or live server are required.

This exercise uses a temporary in-memory SQLite database, a fixed learner identity and two hand-written passages. It invokes the route function directly and runs the worker manually. It intentionally leaves HTTP transport, real authentication, concurrent workers and model generation to the actual application.

### A · Declare the contract

```python
import sqlite3
from uuid import uuid4
from typing import TypedDict

from fastapi import FastAPI, Depends
from pydantic import BaseModel
from langgraph.graph import StateGraph, START, END
from sklearn.feature_extraction.text import TfidfVectorizer

app = FastAPI()
db = sqlite3.connect(":memory:")
db.execute("CREATE TABLE jobs(id TEXT PRIMARY KEY, owner TEXT, status TEXT)")

class Request(BaseModel):
    url: str
    language: str = "english"

def learner():
    return "alice"  # offline fixture only
```

Predict the result of `Request(url="demo").language`. What happens with `Request()`?

### B · Accept and claim work

```python
@app.post("/jobs")
def submit(req: Request, owner: str = Depends(learner)):
    job_id = uuid4().hex
    with db:
        db.execute("INSERT INTO jobs VALUES (?, ?, ?)", (job_id, owner, "QUEUED"))
    return {"id": job_id, "status": "QUEUED", "source": req.url}

def claim_job(job_id):
    with db:
        result = db.execute(
            "UPDATE jobs SET status='RUNNING' WHERE id=? AND status='QUEUED'",
            (job_id,),
        )
    return result.rowcount == 1

def status(job_id, owner):
    row = db.execute(
        "SELECT status FROM jobs WHERE id=? AND owner=?", (job_id, owner)
    ).fetchone()
    return row[0] if row else None
```

Why are the values passed separately from the SQL? The driver binds them as data. The comma in `(job_id,)` builds a one-element tuple.

### C · Route a draft through a graph

```python
class State(TypedDict):
    duration: int
    start: int
    outcome: str

def check(s: State):
    valid = 0 <= s["start"] < s["duration"]
    return {"outcome": "VALID" if valid else "REJECTED"}

def draft(s: State):
    return {"outcome": "COMPLETED"}

builder = StateGraph(State)
builder.add_node("check", check)
builder.add_node("draft", draft)
builder.add_edge(START, "check")
builder.add_conditional_edges(
    "check", lambda s: s["outcome"], {"VALID": "draft", "REJECTED": END}
)
builder.add_edge("draft", END)
workflow = builder.compile()
```

Each node returns only the fields it changes. The router reads the updated state. The fake draft marks success so you can learn routing independently of provider behavior.

### D · Retrieve a passage

```python
def retrieve(question, passages):
    vectorizer = TfidfVectorizer(ngram_range=(1, 2))
    matrix = vectorizer.fit_transform(passages)
    query = vectorizer.transform([question])
    scores = (matrix @ query.T).toarray().ravel()
    best = scores.argmax()
    return passages[best] if scores[best] > 0 else None
```

For this nonempty example, each matrix row represents a passage. Transform the question using the same vocabulary. The dot product of normalized rows measures similarity. Without the positive-score check, an unrelated query could return the first passage simply because every score tied at zero.

### E · Prove the behavior

```python
req = Request(url="demo")
assert req.language == "english"
job = submit(req, learner())
key = job["id"]
assert status(key, "alice") == "QUEUED"
assert status(key, "bob") is None
assert claim_job(key)
assert not claim_job(key)

def run(start):
    return workflow.invoke({"duration": 1994, "start": start, "outcome": "NEW"})

assert run(2955)["outcome"] == "REJECTED"
assert run(1994)["outcome"] == "REJECTED"
outcome = run(120)["outcome"]
with db:
    db.execute("UPDATE jobs SET status=? WHERE id=?", (outcome, key))
assert status(key, "alice") == "COMPLETED"

passages = ["A cache miss requires a lookup.", "A queue stores pending tasks."]
assert retrieve("cache miss", passages) == passages[0]
assert retrieve("photosynthesis", passages) is None
print(status(key, "alice"), retrieve("cache miss", passages))
db.close()
```

Expected output is `COMPLETED A cache miss requires a lookup.`

**Make it yours.** Close the guide. Add a `style` field with default `detailed`. Store the source and style with each job. Add a test that a negative timestamp is rejected. Finally, remove the owner condition in the scratch file only and predict which assertion fails. Restore it and rerun.

## Explain the project without opening your IDE

> NotesGen turns videos and uploads into chapter-wise study material. The API returns a job ID so the learner can see progress. A worker collects evidence, then a graph plans and checks chapters, saving progress as it goes. The UI opens the saved lecture when processing finishes. For follow-up questions, the tutor searches that lecture and gives relevant passages to the answer model.

Rehearse these follow-ups in your own words.

| Interview question | Evidence to include |
|---|---|
| Why use a graph when Python functions exist? | Nodes are Python functions. Conditional edges expose retries, skips and stop conditions. A simple linear function needs less machinery. |
| Why two IDs? | A failed job can exist without a published lecture. The chat ID identifies the saved workspace. |
| Why does a valid JSON response still need review? | It can contain a valid integer timestamp outside the video or a plausible unsupported claim. |
| Where would you look if notes stop at chapter 4? | Inspect job status, saved checkpoint, provider error and review results before retrying. |
| How do you know a fix works? | Reproduce a failure with fixed inputs, add assertions, verify the corrected branch and test a nearby boundary. |

You understand a layer when you can draw its inputs and outputs, implement its smallest useful version, explain a failure mode and show a test that catches it.
