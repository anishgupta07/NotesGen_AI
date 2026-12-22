"""Migration safety tests plus an opt-in round trip against a disposable PostgreSQL."""
from contextlib import closing
import os
from pathlib import Path
import sqlite3
from unittest.mock import patch

import pytest

from core import db
from core.jobs import manager as job_manager
from core.security import accounts
from core.db.migrate_postgres import ImportConflict, copy_records, migrate, snapshot
from core.rag.isolated_engine import _load_documents


def seed():
    user = accounts.register("Reader", "reader@example.org", "example password")
    uid = user["id"]
    doc = {"title": "Networks", "chapters": [{"id": "ch1", "title": "Transport",
           "concepts": [{"id": "tcp", "title": "TCP", "blocks": []}]}]}
    chat = db.create_chat(uid, "Networks", "url", "english", "detailed", "Notes", "Transcript",
                          subject="Systems", structured_notes=doc)
    cid = chat["id"]
    db.add_message(cid, "user", "How does this work?")
    db.create_bookmark(uid, cid, "Start")
    db.upsert_personal_note(uid, cid, "ch1", "Review")
    db.save_practice_attempt(uid, cid, "q", True)
    db.save_note_diagram(cid, uid, "tcp", {"title": "Transport"})
    db.reserve_chat_usage(uid)
    return uid, cid


def test_snapshot_import_and_repeat_protection(isolated_env):
    uid, cid = seed()
    with closing(db.get_db()) as conn, conn:
        conn.execute("UPDATE users SET groq_api_key='never-copy'")
    with snapshot(db.get_db_path()) as source, closing(sqlite3.connect(":memory:")) as target:
        target.row_factory = sqlite3.Row
        db.initialize_schema(target)
        with target:
            copy_records(source, target)
        user = target.execute("SELECT * FROM users").fetchone()
        assert user["id"] == uid and user["groq_api_key"] is None
        assert target.execute("SELECT chat_id FROM messages").fetchone()[0] == cid
        with pytest.raises(ImportConflict, match="already imported"):
            copy_records(source, target)
    with closing(db.get_db()) as conn:
        assert conn.execute("SELECT groq_api_key FROM users").fetchone()[0] == "never-copy"


def test_import_conflict_and_rollback(isolated_env):
    seed()
    with snapshot(db.get_db_path()) as source, closing(sqlite3.connect(":memory:")) as target:
        target.row_factory = sqlite3.Row
        db.initialize_schema(target)
        with target:
            target.execute("INSERT INTO users(id,email,name,password_hash) VALUES ('other','reader@example.org','A','x')")
        with pytest.raises(ImportConflict, match="conflict"), target:
            copy_records(source, target)
        assert target.execute("SELECT count(*) FROM chats").fetchone()[0] == 0
        with pytest.raises(ImportConflict, match="DATABASE_URL"):
            migrate(source, apply=True)


def test_render_cannot_silently_start_with_ephemeral_storage(isolated_env, monkeypatch):
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.setenv("ACCOUNT_DATABASE_URL", "legacy")
    with pytest.raises(RuntimeError, match="DATABASE_URL"):
        db.init_db()


def test_full_database_takes_priority_and_never_falls_back(isolated_env, monkeypatch):
    import sys
    from types import SimpleNamespace

    def offline(url):
        assert url == "postgresql://unused"
        raise ConnectionError("offline")

    monkeypatch.setenv("DATABASE_URL", "postgresql://unused")
    monkeypatch.setenv("ACCOUNT_DATABASE_URL", "legacy")
    monkeypatch.setitem(sys.modules, "core.db.postgres", SimpleNamespace(connect=offline))
    assert not accounts.enabled()
    with pytest.raises(ConnectionError):
        db.init_db()


def test_postgres_round_trip(isolated_env, monkeypatch):
    url = os.getenv("NOTESGEN_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set NOTESGEN_TEST_DATABASE_URL to a fresh, disposable notesgen_test database")
    uid, cid = seed()
    with snapshot(db.get_db_path()) as source:
        monkeypatch.setenv("DATABASE_URL", url)
        with db.get_db() as conn:
            assert conn.info.dbname == "notesgen_test"
            assert not conn.execute("SELECT 1 FROM pg_namespace WHERE nspname='notesgen_private'").fetchone()
        migrate(source)
        with db.get_db() as conn:
            assert not conn.execute("SELECT 1 FROM pg_namespace WHERE nspname='notesgen_private'").fetchone()
        migrate(source, apply=True)

    monkeypatch.setenv("DATA_DIR", str(isolated_env / "replacement"))
    from core.config import reset_settings_cache
    reset_settings_cache()
    db.init_db()
    assert accounts.login("reader@example.org", "example password")["id"] == uid
    assert db.get_chat(cid, uid)["diagrams"]["tcp"]["title"] == "Transport"
    assert db.get_chat(cid, "other") is None
    assert db.get_all_chats(uid, "network")[0]["id"] == cid
    assert db.list_bookmarks(uid)[0]["chat_id"] == cid
    assert db.list_personal_notes(uid, cid)[0]["content"] == "Review"
    assert db.list_practice_attempts(uid)[0]["question_id"] == "q"
    assert db.get_daily_usage_count(uid, "chat") == 1
    assert any("TCP" in d.page_content for d in _load_documents(cid, uid))
    assert not db.get_db_path().exists()
    with patch.object(job_manager._EXECUTOR, "submit"):
        video = job_manager.enqueue_youtube_job(uid, "https://youtu.be/8hly31xKli0")
        assert job_manager.enqueue_youtube_job(uid, "https://youtu.be/8hly31xKli0")["id"] == video["id"]
        job_manager.cancel_job(video["id"], uid)
        upload = isolated_env / "sample.mp3"
        upload.write_bytes(b"media" * 240000)
        job = job_manager.enqueue_upload_job(uid, str(upload), upload.name)
        restored = Path(job_manager._restore_upload(job["id"], upload.name))
        assert restored.read_bytes() == upload.read_bytes()
        job_manager._save_checkpoint(job["id"], transcript="done")
        with db.get_db() as conn:
            assert not conn.execute("SELECT 1 FROM pending_uploads").fetchone()
