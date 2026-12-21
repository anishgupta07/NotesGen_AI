"""PostgreSQL and local SQLite connection helpers for NotesGen AI 2.0."""

from __future__ import annotations

import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from core.config import get_settings


def utc_now_iso() -> str:
    """Return the current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).isoformat()


def get_db_path() -> Path:
    settings = get_settings()
    settings.ensure_directories()
    return settings.data_dir / "notesgen.db"


def postgres_enabled() -> bool:
    return bool(os.getenv("DATABASE_URL", "").strip())


def get_db() -> Any:
    if postgres_enabled():
        from core.db.postgres import connect

        return connect(os.environ["DATABASE_URL"].strip())

    conn = sqlite3.connect(get_db_path(), timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def begin_write(conn: Any) -> None:
    """Serialize short read-modify-write transactions (quota, queue, diagram edits)."""
    if isinstance(conn, sqlite3.Connection):
        conn.execute("BEGIN IMMEDIATE")
    else:
        conn.execute("SELECT pg_advisory_xact_lock(71942001)")
