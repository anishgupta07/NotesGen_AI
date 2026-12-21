"""PostgreSQL connection adapter for the shared NotesGen schema and repository queries."""

from __future__ import annotations

from typing import Any
from urllib.parse import urlparse

import psycopg
from psycopg.rows import dict_row


class RepositoryCursor(psycopg.Cursor):
    """Translates qmark (`?`) placeholders used in shared SQL queries to psycopg `%s`."""

    def execute(self, query: Any, params: Any = None, **kwargs: Any):
        # Repository SQL uses qmark placeholders without literal '?'; never interpolate values.
        if isinstance(query, str) and params:
            query = query.replace("?", "%s")
        return super().execute(query, params, **kwargs)


def connect(url: str):
    host = (urlparse(url).hostname or "").lower()
    if "-pooler." in host:
        raise ValueError(
            "DATABASE_URL uses a Neon pooled (-pooler) endpoint. "
            "Turn Connection pooling OFF in Neon and use the direct URL instead."
        )
    conn = psycopg.connect(
        url,
        connect_timeout=15,
        row_factory=dict_row,
        options="-c search_path=notesgen_private -c timezone=UTC -c datestyle=ISO,YMD",
    )
    conn.cursor_factory = RepositoryCursor
    return conn


def migrate_accounts(cursor: Any) -> None:
    """Adopt the earlier PostgreSQL login store once, keeping IDs and password hashes."""
    cursor.execute("SELECT 1 FROM schema_migrations WHERE id='003_unify_accounts'")
    if cursor.fetchone():
        return
    cursor.execute("SELECT to_regclass('notesgen_private.accounts') AS legacy")
    if cursor.fetchone()["legacy"]:
        cursor.execute(
            """INSERT INTO users (id, email, name, password_hash)
               SELECT id, email, name, password_hash FROM notesgen_private.accounts"""
        )
    cursor.execute(
        """INSERT INTO schema_migrations VALUES
           ('003_unify_accounts', 'Unified PostgreSQL account and lecture storage', CURRENT_TIMESTAMP::text)"""
    )
