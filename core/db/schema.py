"""Idempotent schema initialization and non-destructive migrations for SQLite and PostgreSQL."""

from __future__ import annotations

import os
import sqlite3
from contextlib import closing
from typing import Any

from core.db.connection import begin_write, get_db, postgres_enabled, utc_now_iso


def _table_columns(cursor: Any, table_name: str) -> set[str]:
    if not isinstance(cursor, sqlite3.Cursor):
        cursor.execute(
            """SELECT column_name FROM information_schema.columns
               WHERE table_schema = current_schema() AND table_name = ?""",
            (table_name,),
        )
        return {r["column_name"] for r in cursor.fetchall()}
    cursor.execute(f"PRAGMA table_info({table_name})")
    return {row["name"] for row in cursor.fetchall()}


def _has_migration(cursor: Any, migration_id: str) -> bool:
    cursor.execute("SELECT 1 FROM schema_migrations WHERE id = ?", (migration_id,))
    return cursor.fetchone() is not None


def _record_migration(cursor: Any, migration_id: str, description: str) -> None:
    cursor.execute(
        "INSERT INTO schema_migrations (id, description, applied_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
        (migration_id, description, utc_now_iso()),
    )


def init_db() -> None:
    """Create tables and run safe, idempotent schema migrations without losing user data."""
    if os.getenv("RENDER", "").lower() == "true" and not postgres_enabled():
        raise RuntimeError(
            "Render requires DATABASE_URL for full PostgreSQL storage. Check the web service environment."
        )
    with closing(get_db()) as conn, conn:
        if isinstance(conn, sqlite3.Connection):
            conn.execute("PRAGMA journal_mode=WAL")
        initialize_schema(conn)


def _create_core_tables(cursor: Any) -> None:
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS schema_migrations (
            id TEXT PRIMARY KEY,
            description TEXT NOT NULL,
            applied_at TEXT NOT NULL
        )
        """
    )

    # Legacy BYOK columns remain nullable if present and are never exposed.
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            email TEXT UNIQUE NOT NULL,
            name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            groq_api_key TEXT,
            langsmith_api_key TEXT,
            theme_preference TEXT DEFAULT 'light',
            notes_font_preference TEXT DEFAULT 'standard',
            created_at TEXT DEFAULT (CAST(CURRENT_TIMESTAMP AS TEXT))
        )
        """
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_users_email ON users (email)")

    user_cols = _table_columns(cursor, "users")
    if "auth_version" not in user_cols:
        cursor.execute("ALTER TABLE users ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 0")
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS password_resets (
            user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            digest TEXT UNIQUE NOT NULL,
            expires_at BIGINT NOT NULL
        )
    """)
    if "theme_preference" not in user_cols:
        cursor.execute("ALTER TABLE users ADD COLUMN theme_preference TEXT DEFAULT 'light'")
    if "notes_font_preference" not in user_cols:
        cursor.execute("ALTER TABLE users ADD COLUMN notes_font_preference TEXT DEFAULT 'standard'")

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS folders (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            name TEXT NOT NULL,
            subject TEXT DEFAULT 'General',
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        )
        """
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_folders_user_id ON folders (user_id)")

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS chats (
            id TEXT PRIMARY KEY,
            user_id TEXT,
            folder_id TEXT,
            title TEXT NOT NULL,
            video_url TEXT NOT NULL,
            language TEXT DEFAULT 'english',
            note_style TEXT DEFAULT 'detailed',
            subject TEXT DEFAULT 'General',
            schema_version INTEGER DEFAULT 1,
            notes TEXT NOT NULL,
            structured_notes TEXT,
            revision_notes TEXT,
            practice_questions TEXT,
            transcript TEXT NOT NULL,
            source_type TEXT DEFAULT 'youtube',
            source_metadata TEXT,
            coverage_report TEXT,
            last_chapter_id TEXT,
            progress_json TEXT,
            created_at TEXT DEFAULT (CAST(CURRENT_TIMESTAMP AS TEXT)),
            updated_at TEXT,
            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        )
        """
    )

    chat_cols = _table_columns(cursor, "chats")
    chat_migrations = [
        ("user_id", "ALTER TABLE chats ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE CASCADE"),
        ("folder_id", "ALTER TABLE chats ADD COLUMN folder_id TEXT"),
        ("subject", "ALTER TABLE chats ADD COLUMN subject TEXT DEFAULT 'General'"),
        ("schema_version", "ALTER TABLE chats ADD COLUMN schema_version INTEGER DEFAULT 1"),
        ("structured_notes", "ALTER TABLE chats ADD COLUMN structured_notes TEXT"),
        ("revision_notes", "ALTER TABLE chats ADD COLUMN revision_notes TEXT"),
        ("practice_questions", "ALTER TABLE chats ADD COLUMN practice_questions TEXT"),
        ("source_type", "ALTER TABLE chats ADD COLUMN source_type TEXT DEFAULT 'youtube'"),
        ("source_metadata", "ALTER TABLE chats ADD COLUMN source_metadata TEXT"),
        ("coverage_report", "ALTER TABLE chats ADD COLUMN coverage_report TEXT"),
        ("last_chapter_id", "ALTER TABLE chats ADD COLUMN last_chapter_id TEXT"),
        ("progress_json", "ALTER TABLE chats ADD COLUMN progress_json TEXT"),
        ("updated_at", "ALTER TABLE chats ADD COLUMN updated_at TEXT"),
    ]
    for col_name, ddl in chat_migrations:
        if col_name not in chat_cols:
            cursor.execute(ddl)

    cursor.execute("CREATE INDEX IF NOT EXISTS idx_chats_user_id ON chats (user_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_chats_folder_id ON chats (folder_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_chats_subject ON chats (subject)")


def _create_workspace_tables(cursor: Any) -> None:
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS messages (
            id TEXT PRIMARY KEY,
            chat_id TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TEXT DEFAULT (CAST(CURRENT_TIMESTAMP AS TEXT)),
            FOREIGN KEY (chat_id) REFERENCES chats (id) ON DELETE CASCADE
        )
        """
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_messages_chat_id ON messages (chat_id)")

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS bookmarks (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            chat_id TEXT NOT NULL,
            chapter_id TEXT,
            concept_id TEXT,
            title TEXT NOT NULL,
            note TEXT,
            timestamp_sec INTEGER,
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
            FOREIGN KEY (chat_id) REFERENCES chats (id) ON DELETE CASCADE
        )
        """
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_bookmarks_user_chat ON bookmarks (user_id, chat_id)")

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS personal_notes (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            chat_id TEXT NOT NULL,
            chapter_id TEXT NOT NULL DEFAULT 'general',
            content TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            UNIQUE (user_id, chat_id, chapter_id),
            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
            FOREIGN KEY (chat_id) REFERENCES chats (id) ON DELETE CASCADE
        )
        """
    )

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS practice_attempts (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            chat_id TEXT NOT NULL,
            question_id TEXT NOT NULL,
            concept_id TEXT,
            selected_answer TEXT,
            is_correct INTEGER NOT NULL DEFAULT 0,
            needs_revision INTEGER NOT NULL DEFAULT 0,
            attempted_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
            FOREIGN KEY (chat_id) REFERENCES chats (id) ON DELETE CASCADE
        )
        """
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_practice_user_chat ON practice_attempts (user_id, chat_id)")

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS note_diagrams (
            chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
            concept_id TEXT NOT NULL,
            diagram TEXT NOT NULL,
            PRIMARY KEY (chat_id, concept_id)
        )
        """
    )


def _create_platform_tables(cursor: Any) -> None:
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS gemini_video_usage (
            day_key TEXT PRIMARY KEY, seconds_used BIGINT NOT NULL, calls BIGINT NOT NULL
        )
    """)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS model_usage (
            month_key TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL,
            task TEXT NOT NULL, calls BIGINT NOT NULL, tokens BIGINT NOT NULL,
            input_tokens BIGINT NOT NULL, output_tokens BIGINT NOT NULL,
            PRIMARY KEY (month_key, provider, model, task)
        )
    """)
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS generation_jobs (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            status TEXT NOT NULL,
            source_type TEXT NOT NULL,
            source_input TEXT NOT NULL,
            normalized_video_id TEXT,
            language TEXT NOT NULL,
            note_style TEXT NOT NULL,
            timeline_mode TEXT DEFAULT 'full',
            start_time TEXT,
            end_time TEXT,
            subject_hint TEXT,
            folder_id TEXT,
            force_regenerate INTEGER DEFAULT 0,
            current_step TEXT,
            total_chapters INTEGER DEFAULT 0,
            completed_chapters INTEGER DEFAULT 0,
            partial_result_json TEXT,
            chat_id TEXT,
            error_message TEXT,
            metadata_json TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        )
        """
    )
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS job_checkpoints (
            job_id TEXT PRIMARY KEY REFERENCES generation_jobs(id) ON DELETE CASCADE,
            upload_path TEXT,
            transcript TEXT,
            plan TEXT
        )
        """
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_queue ON generation_jobs(status, created_at)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_jobs_user_status ON generation_jobs (user_id, status)")

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS lecture_cache (
            cache_key TEXT PRIMARY KEY,
            cache_layer TEXT NOT NULL,
            video_id TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            schema_version INTEGER NOT NULL,
            prompt_version TEXT NOT NULL,
            model_config TEXT NOT NULL,
            created_at TEXT NOT NULL,
            expires_at TEXT
        )
        """
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_cache_video_layer ON lecture_cache (video_id, cache_layer)")

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS usage_records (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            date_key TEXT NOT NULL,
            action_type TEXT NOT NULL,
            tokens_used INTEGER DEFAULT 0,
            duration_seconds INTEGER DEFAULT 0,
            provider TEXT,
            model TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        )
        """
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_usage_user_date ON usage_records (user_id, date_key, action_type)"
    )


def _apply_data_migrations(cursor: Any, pg: bool) -> None:
    if not _has_migration(cursor, "001_remove_byok_credentials"):
        ucols = _table_columns(cursor, "users")
        if "groq_api_key" in ucols and "langsmith_api_key" in ucols:
            cursor.execute("UPDATE users SET groq_api_key = NULL, langsmith_api_key = NULL")
        elif "groq_api_key" in ucols:
            cursor.execute("UPDATE users SET groq_api_key = NULL")
        _record_migration(
            cursor,
            "001_remove_byok_credentials",
            "Purged legacy user-stored BYOK API keys while preserving user accounts, notes, and chat history.",
        )

    if not _has_migration(cursor, "002_notesgen_v2_schema"):
        _record_migration(
            cursor,
            "002_notesgen_v2_schema",
            "Initialized NotesGen 2.0 folders, bookmarks, personal notes, practice attempts, jobs, cache, and usage tables.",
        )

    if pg:
        from core.db.postgres import migrate_accounts

        migrate_accounts(cursor)
        cursor.execute(
            """CREATE TABLE IF NOT EXISTS pending_uploads (
                   job_id TEXT REFERENCES job_checkpoints(job_id) ON DELETE CASCADE,
                   part INTEGER NOT NULL,
                   payload BYTEA NOT NULL,
                   PRIMARY KEY(job_id, part)
               )"""
        )


def initialize_schema(conn: Any) -> None:
    cursor = conn.cursor()
    pg = not isinstance(conn, sqlite3.Connection)
    if pg:
        begin_write(conn)
        cursor.execute("CREATE SCHEMA IF NOT EXISTS notesgen_private")
        cursor.execute("SET LOCAL search_path TO notesgen_private")

    _create_core_tables(cursor)
    _create_workspace_tables(cursor)
    _create_platform_tables(cursor)
    _apply_data_migrations(cursor, pg)
