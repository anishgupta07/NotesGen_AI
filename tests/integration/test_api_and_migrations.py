"""Integration tests for migrations, BYOK removal, auth, user isolation, jobs, cache, and RAG."""

from __future__ import annotations

import hashlib
import sqlite3
from unittest.mock import patch

from fastapi.testclient import TestClient

from core.config import reset_settings_cache
from core.db import get_db_path, init_db
from core.ai.note_schemas import (
    ChapterGenerationPayload,
    Concept,
    ContentBlock,
    LectureOutlineResponse,
    ChapterOutlineItem,
    PracticeQuestion,
    RevisionItem,
    SourceReference,
    VideoEvidenceExtraction,
    VideoEvidenceSegment,
)


def _mock_video_evidence():
    return VideoEvidenceExtraction(
        videoTitle="Graph BFS Explained",
        estimatedDurationSeconds=600,
        detectedSubject="Data Structures",
        detectedTemplate="dsa",
        isEducational=True,
        educationalReason="Computer science algorithm lecture.",
        segments=[
            VideoEvidenceSegment(
                startTime=0,
                endTime=300,
                topic="BFS Level Order Traversal",
                spokenSummary="BFS visits neighbours layer by layer using a queue.",
                visualObservations="Whiteboard tree diagram showing level 0, 1, 2.",
                instructorAnalogies=["Ripples spreading in a pond"],
                formulasOrCode="O(V + E)",
            )
        ],
    )


def _mock_outline():
    return LectureOutlineResponse(
        title="Graph BFS Explained",
        subject="Data Structures",
        detectedTemplate="dsa",
        chapters=[
            ChapterOutlineItem(
                id="chapter-1",
                title="BFS Level Order Traversal",
                startTime=0,
                endTime=300,
                topicSummary="Why BFS uses a Queue",
            )
        ],
    )


def _mock_chapter_payload():
    return ChapterGenerationPayload(
        objectives=["Understand BFS traversal order"],
        prerequisites=["Basic graph representation"],
        concepts=[
            Concept(
                id="concept-1",
                title="Why BFS Uses a Queue",
                summary="FIFO queue preserves discovery level.",
                blocks=[
                    ContentBlock(
                        type="analogy",
                        content="Just like ripples spreading in a pond, BFS explores closest nodes first.",
                        sourceType="instructor",
                        startTime=25,
                    ),
                    ContentBlock(
                        type="code",
                        language="python",
                        content="from collections import deque\nq = deque([src])",
                        sourceType="instructor",
                    ),
                ],
                sourceReferences=[SourceReference(startTime=0, endTime=180)],
            )
        ],
        takeaways=["BFS uses FIFO Queue and runs in O(V+E)."],
        revision=[
            RevisionItem(
                id="rev-1",
                chapterId="chapter-1",
                title="BFS Data Structure",
                type="flashcard",
                content="Queue",
                front="Which data structure drives BFS?",
                back="Queue (FIFO)",
            )
        ],
        practiceQuestions=[
            PracticeQuestion(
                id="q-1",
                type="mcq",
                question="What data structure does BFS use?",
                options=["Stack", "Queue"],
                correctAnswer="Queue",
                explanation="FIFO order visits nodes level by level.",
                timestamp=25,
                difficulty="easy",
            )
        ],
    )


def test_v1_database_migration_preserves_accounts_notes_and_removes_byok(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.setenv("JWT_SECRET", "migration_test_secret_1234567890")
    reset_settings_cache()

    db_file = tmp_path / "notesgen.db"
    conn = sqlite3.connect(db_file)
    salt = "0011223344556677"
    derived = hashlib.pbkdf2_hmac("sha256", b"oldpass123", salt.encode(), 100_000).hex()
    old_hash = f"pbkdf2:sha256:100000${salt}${derived}"

    with conn:
        conn.execute(
            """
            CREATE TABLE users (
                id TEXT PRIMARY KEY,
                email TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                groq_api_key TEXT,
                langsmith_api_key TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE chats (
                id TEXT PRIMARY KEY,
                user_id TEXT,
                title TEXT NOT NULL,
                video_url TEXT NOT NULL,
                language TEXT DEFAULT 'english',
                note_style TEXT DEFAULT 'detailed',
                notes TEXT NOT NULL,
                transcript TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE messages (
                id TEXT PRIMARY KEY,
                chat_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.execute(
            "INSERT INTO users (id, email, name, password_hash, groq_api_key, langsmith_api_key) VALUES (?, ?, ?, ?, ?, ?)",
            ("u-legacy", "legacy@example.com", "Legacy User", old_hash, "gsk_old_user_key", "lsv2_old_key"),
        )
        conn.execute(
            "INSERT INTO chats (id, user_id, title, video_url, notes, transcript) VALUES (?, ?, ?, ?, ?, ?)",
            ("c-legacy", "u-legacy", "Legacy Lecture", "https://youtu.be/abc12345678", "## Old Notes", "[00:00] Old text"),
        )
        conn.execute(
            "INSERT INTO messages (id, chat_id, role, content) VALUES (?, ?, ?, ?)",
            ("m-legacy", "c-legacy", "user", "What is this?"),
        )
    conn.close()

    # Run v2 migration
    init_db()

    conn2 = sqlite3.connect(get_db_path())
    conn2.row_factory = sqlite3.Row
    u = dict(conn2.execute("SELECT * FROM users WHERE id = 'u-legacy'").fetchone())
    c = dict(conn2.execute("SELECT * FROM chats WHERE id = 'c-legacy'").fetchone())
    m = dict(conn2.execute("SELECT * FROM messages WHERE id = 'm-legacy'").fetchone())
    conn2.close()

    assert u["email"] == "legacy@example.com"
    assert u["groq_api_key"] is None
    assert u["langsmith_api_key"] is None
    assert c["notes"] == "## Old Notes"
    assert m["content"] == "What is this?"

    # Verify legacy user can log in and password upgrades transparently to bcrypt
    import server
    client = TestClient(server.app)
    login_res = client.post("/api/auth/login", json={"email": "legacy@example.com", "password": "oldpass123"})
    assert login_res.status_code == 200
    token = login_res.json()["token"]

    conn3 = sqlite3.connect(get_db_path())
    new_hash = conn3.execute("SELECT password_hash FROM users WHERE id = 'u-legacy'").fetchone()[0]
    conn3.close()
    assert new_hash.startswith("$2")

    # Legacy note is readable
    chat_res = client.get("/api/chats/c-legacy", headers={"Authorization": f"Bearer {token}"})
    assert chat_res.status_code == 200
    assert chat_res.json()["notes"] == "## Old Notes"


def test_end_to_end_youtube_job_cache_isolation_rag_and_quota(isolated_env):
    import server
    client = TestClient(server.app)

    # 1. Register User A & User B without any API keys
    r_a = client.post("/api/auth/register", json={"name": "Alice", "email": "alice@example.com", "password": "Study!Pass1234"})
    assert r_a.status_code == 200
    token_a = r_a.json()["token"]
    assert "groq_api_key" not in r_a.json()["user"]

    r_b = client.post("/api/auth/register", json={"name": "Bob", "email": "bob@example.com", "password": "Study!Pass1234"})
    assert r_b.status_code == 200
    token_b = r_b.json()["token"]

    headers_a = {"Authorization": f"Bearer {token_a}"}
    headers_b = {"Authorization": f"Bearer {token_b}"}

    # A provider estimate and a fabricated late segment must not override the runtime.
    evidence = _mock_video_evidence()
    evidence.estimatedDurationSeconds = 3100
    evidence.segments.append(evidence.segments[0].model_copy(update={
        "startTime": 2955, "endTime": 3100, "topic": "Unsupported extra chapter"
    }))
    # 2. Mock Gemini video understanding + structured generation and run synchronous job
    with patch("core.graphs.sources.fetch_video_oembed_metadata", return_value={"title": "Graph BFS Explained", "public": True, "duration_seconds": 600}), \
         patch("core.graphs.sources.analyze_youtube_video_with_gemini", return_value=evidence), \
         patch("core.ai.notes_generator._invoke_structured_json", side_effect=[_mock_outline(), _mock_chapter_payload()]):
        gen_res = client.post(
            "/api/generate-notes",
            headers=headers_a,
            json={"url": "https://youtu.be/8hly31xKli0", "language": "english", "style": "detailed"},
        )

    assert gen_res.status_code == 200, gen_res.text
    chat_data = gen_res.json()
    chat_id = chat_data["id"]
    assert chat_data["title"] == "Graph BFS Explained"
    assert chat_data["schema_version"] == 2
    assert chat_data["structured_notes"]["source"]["durationSeconds"] == 600
    assert "Unsupported extra chapter" not in chat_data["structured_notes"]["evidenceTranscript"]
    assert len(chat_data["structured_notes"]["chapters"]) == 1

    # 3. Cross-user authorization check: Bob cannot access Alice's lecture, chat, or PDF
    assert client.get(f"/api/chats/{chat_id}", headers=headers_b).status_code == 404
    assert client.delete(f"/api/chats/{chat_id}", headers=headers_b).status_code == 404
    assert client.get(f"/api/chats/{chat_id}/export-pdf", headers=headers_b).status_code == 404

    # 4. Cache hit check: Bob generating the same public YouTube video hits cache with zero extra AI calls
    with patch("core.graphs.sources.fetch_video_oembed_metadata", return_value={"title": "Graph BFS Explained", "public": True, "duration_seconds": 600}), \
         patch("core.graphs.sources.analyze_youtube_video_with_gemini", side_effect=AssertionError("Should hit cache!")):
        bob_res = client.post(
            "/api/generate-notes",
            headers=headers_b,
            json={"url": "https://www.youtube.com/watch?v=8hly31xKli0", "language": "english", "style": "detailed"},
        )
    assert bob_res.status_code == 200
    assert bob_res.json()["id"] != chat_id

    # 5. Bookmarks, personal notes, practice attempt, PDF export
    bm_res = client.post(
        "/api/bookmarks",
        headers=headers_a,
        json={"chat_id": chat_id, "chapter_id": "chapter-1", "concept_id": "concept-1", "title": "Queue in BFS", "timestamp_sec": 25},
    )
    assert bm_res.status_code == 200

    pn_res = client.put(
        f"/api/chats/{chat_id}/personal-notes",
        headers=headers_a,
        json={"chapter_id": "chapter-1", "content": "Remember FIFO!"},
    )
    assert pn_res.status_code == 200

    pa_res = client.post(
        f"/api/chats/{chat_id}/practice/attempt",
        headers=headers_a,
        json={"question_id": "q-1", "selected_answer": "Queue", "is_correct": True, "needs_revision": False},
    )
    assert pa_res.status_code == 200

    pdf_res = client.get(f"/api/chats/{chat_id}/export-pdf?style=handwritten&theme=dark", headers=headers_a)
    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF")

    # 6. Topic-isolated RAG chat + daily chat quota enforcement (limit=5 in conftest)
    class _FakeLLM:
        model_name = "mock-llm"
        def invoke(self, _messages):
            class _R:
                content = "BFS uses a Queue (ripples in a pond analogy at [00:25])."
                usage_metadata = {"input_tokens": 120, "output_tokens": 20, "total_tokens": 140}
            return _R()

    with patch("core.rag.isolated_engine.get_text_llm", return_value=_FakeLLM()):
        for _ in range(5):
            c_res = client.post(f"/api/chats/{chat_id}/chat", headers=headers_a, json={"question": "Why queue?"})
            assert c_res.status_code == 200
        # 6th message exceeds DAILY_CHAT_LIMIT=5
        over = client.post(f"/api/chats/{chat_id}/chat", headers=headers_a, json={"question": "One more?"})
        assert over.status_code == 429


def test_gemini_fallback_to_authorized_transcript(isolated_env):
    import server
    from core.ai.gemini_video import GeminiVideoUnavailableError

    client = TestClient(server.app)
    r = client.post("/api/auth/register", json={"name": "Cara", "email": "cara@example.com", "password": "Study!Pass1234"})
    headers = {"Authorization": f"Bearer {r.json()['token']}"}

    with patch("core.graphs.sources.fetch_video_oembed_metadata", return_value={"title": "Fallback Lecture", "public": True, "duration_seconds": 600}), \
         patch("core.graphs.sources.analyze_youtube_video_with_gemini", side_effect=GeminiVideoUnavailableError("Quota")) as analyze, \
         patch("core.graphs.sources.get_youtube_transcript_with_timestamps", return_value="[00:00] BFS uses a queue for level order traversal in graphs."), \
         patch("core.graphs.sources.check_video_educational", return_value=(True, "Educational")), \
         patch("core.ai.notes_generator._invoke_structured_json", side_effect=[_mock_outline(), _mock_chapter_payload()]):
        res = client.post(
            "/api/generate-notes",
            headers=headers,
            json={"url": "https://youtu.be/9bZkp7q19f0", "language": "english", "style": "detailed"},
        )

    assert res.status_code == 200
    assert res.json()["source_metadata"]["ingestionMethod"] == "youtube_transcript"
    assert analyze.call_count == 1


def test_timeout_without_captions_retries_with_fewer_frames(isolated_env):
    from core.ai.gemini_video import GeminiVideoUnavailableError
    from core.jobs import manager as jobs
    from core.db import create_user

    user = create_user("Test", "retry@example.com", "unused")
    with patch("core.graphs.sources.fetch_video_oembed_metadata", return_value={"public": True, "duration_seconds": 600}), \
         patch("core.graphs.sources.analyze_youtube_video_with_gemini",
                      side_effect=[GeminiVideoUnavailableError("Timed out"), _mock_video_evidence()]) as analyze, \
         patch("core.graphs.sources.get_youtube_transcript_with_timestamps", return_value=None) as captions, \
         patch("core.graphs.sources.check_video_educational", return_value=(True, "Educational")), \
         patch("core.ai.notes_generator._invoke_structured_json", side_effect=[_mock_outline(), _mock_chapter_payload()]):
        result = jobs.enqueue_youtube_job(user["id"], "https://youtu.be/8hly31xKli0", run_async=False)
    assert result["status"] == "COMPLETED", result.get("error_message")
    assert captions.call_count == 1
    assert [call.kwargs["reduced_sampling"] for call in analyze.call_args_list] == [False, True]


def test_file_upload_validation_and_playlist_discovery_and_job_cancel(isolated_env):
    import server
    from core.jobs.manager import recover_stale_jobs

    client = TestClient(server.app)
    r = client.post("/api/auth/register", json={"name": "Dan", "email": "dan@example.com", "password": "Study!Pass1234"})
    headers = {"Authorization": f"Bearer {r.json()['token']}"}

    # Invalid file extension rejected
    bad_up = client.post(
        "/api/jobs/upload",
        headers=headers,
        files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
    )
    assert bad_up.status_code == 400

    # Valid upload mocked
    with patch("core.graphs.sources.process_uploaded_media", return_value=["chunk.mp3"]), \
         patch("core.graphs.sources.transcribe_all", return_value="[00:00] Dynamic programming memoization tutorial."), \
         patch("core.graphs.sources.check_video_educational", return_value=(True, "Educational")), \
         patch("core.ai.notes_generator._invoke_structured_json", side_effect=[_mock_outline(), _mock_chapter_payload()]):
        good_up = client.post(
            "/api/generate-from-file",
            headers=headers,
            files={"file": ("lecture.mp3", b"ID3fake_mp3_data", "audio/mpeg")},
            data={"language": "english", "style": "detailed"},
        )
    assert good_up.status_code == 200
    assert good_up.json()["source_metadata"]["ingestionMethod"] == "groq_whisper"

    # Playlist discovery mocked
    mock_pl = {
        "playlist_id": "PL1234567890",
        "title": "DSA Course",
        "source": "youtube_public_feed",
        "videos": [
            {"video_id": "8hly31xKli0", "url": "https://www.youtube.com/watch?v=8hly31xKli0", "title": "Intro", "position": 0, "duration_seconds": 600},
            {"video_id": "9bZkp7q19f0", "url": "https://www.youtube.com/watch?v=9bZkp7q19f0", "title": "Lecture 2", "position": 1, "duration_seconds": 700},
        ],
    }
    with patch("api.routes.jobs.discover_playlist_videos", return_value=mock_pl):
        pl_res = client.post("/api/playlists/discover", headers=headers, json={"url": "https://www.youtube.com/playlist?list=PL1234567890"})
    assert pl_res.status_code == 200
    assert len(pl_res.json()["videos"]) == 2

    # Job cancel & stale recovery check
    from core.db import get_db
    db = get_db()
    with db:
        db.execute(
            "INSERT INTO generation_jobs (id, user_id, status, source_type, source_input, language, note_style, created_at, updated_at) "
            "VALUES ('job-stale-1', ?, 'GENERATING_NOTES', 'youtube', 'https://youtu.be/8hly31xKli0', 'english', 'detailed', '2026-01-01', '2026-01-01')",
            (r.json()["user"]["id"],),
        )
    db.close()

    cancel_res = client.post("/api/jobs/job-stale-1/cancel", headers=headers)
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "CANCELLED"

    # Stale job recovery
    db = get_db()
    with db:
        db.execute(
            "INSERT INTO generation_jobs (id, user_id, status, source_type, source_input, language, note_style, created_at, updated_at) "
            "VALUES ('job-stale-2', ?, 'ANALYZING_VIDEO', 'youtube', 'https://youtu.be/8hly31xKli0', 'english', 'detailed', '2026-01-01', '2026-01-01')",
            (r.json()["user"]["id"],),
        )
    db.close()
    assert recover_stale_jobs() == 1



def test_interrupted_chapter_resumes_once_without_caching_partial(isolated_env):
    from core.jobs import manager as jobs
    from core.jobs.cache import build_cache_key, get_cached_payload
    from core.db import create_user, get_daily_usage_count, get_all_chats

    uid = create_user("A", "a@example.org", "unused")["id"]
    outline = _mock_outline()
    outline.chapters.append(outline.chapters[0].model_copy(update={"id": "chapter-2"}))
    with patch("core.graphs.sources.fetch_video_oembed_metadata", return_value={"public": True, "duration_seconds": 600}), \
         patch("core.graphs.sources.analyze_youtube_video_with_gemini", return_value=_mock_video_evidence()), \
         patch("core.graphs.chapters.time.sleep"), \
         patch("core.ai.notes_generator._invoke_structured_json",
               side_effect=[outline, _mock_chapter_payload(), RuntimeError("interrupted")]):
        job = jobs.enqueue_youtube_job(uid, "https://youtu.be/8hly31xKli0", run_async=False)
    assert job["status"] == "PARTIALLY_COMPLETED"
    assert job["completed_chapters"] == 1 and job["total_chapters"] == 2
    key = build_cache_key("notes", "8hly31xKli0")
    assert get_cached_payload(key) is None
    assert get_daily_usage_count(uid, "generation") == 0
    with patch.object(jobs._EXECUTOR, "submit", side_effect=lambda fn, *args: fn(*args)), \
         patch("core.ai.notes_generator._invoke_structured_json", return_value=_mock_chapter_payload()) as model:
        result = jobs.resume_job(job["id"], uid)
        assert result["status"] == "COMPLETED"
        assert model.call_count == 1
        jobs._run_job(job["id"])
    assert len(get_cached_payload(key)["chapters"]) == 2
    assert len(get_all_chats(uid)) == 1
    assert get_daily_usage_count(uid, "generation") == 1


def test_playlist_survives_restart_and_advances_without_browser(isolated_env):
    from core.jobs import manager as jobs
    from core.db import create_user
    uid = create_user("B", "b@example.org", "unused")["id"]
    urls = ["https://youtu.be/8hly31xKli0", "https://youtu.be/9bZkp7q19f0"]
    with patch.object(jobs._EXECUTOR, "submit"):
        result = jobs.enqueue_youtube_job(uid, urls[0], playlist_urls=urls, source_type="playlist_item")
        assert result["accepted_urls"] == urls
        jobs._update_job(result["started_job"]["id"], status="ANALYZING_VIDEO")
    assert jobs.recover_stale_jobs() == 1
    def finish(job):
        jobs._update_job(job["id"], status="COMPLETED")
    with patch.object(jobs._EXECUTOR, "submit", side_effect=lambda fn, *args: fn(*args)), \
         patch("core.graphs.lecture.run_lecture", side_effect=finish) as worker:
        jobs.start_pending_jobs()
        assert worker.call_count == 2
    assert [j["status"] for j in jobs.list_user_jobs(uid)] == ["COMPLETED", "COMPLETED"]


def test_account_and_session_survive_local_restart(isolated_env, monkeypatch):
    import server
    from core import config
    monkeypatch.delenv("JWT_SECRET")
    monkeypatch.setattr(config, "is_cloud_environment", lambda: False)
    reset_settings_cache()
    client = TestClient(server.app)
    account = client.post("/api/auth/register", json={
        "name": "Student", "email": "student@example.org", "password": "Study!Pass1234"
    }).json()
    reset_settings_cache()
    init_db()
    response = client.get("/api/auth/me", headers={"Authorization": "Bearer " + account["token"]})
    assert response.status_code == 200
    assert response.json()["id"] == account["user"]["id"]
