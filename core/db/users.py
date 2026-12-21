"""User account CRUD and preference updates."""

from __future__ import annotations

import uuid
from contextlib import closing
from typing import Any, Dict, Optional

from core.db.connection import get_db, utc_now_iso


class DuplicateEmail(Exception):
    """Raised when attempting to create a user with an already registered email."""


def _sanitize_user_row(row: Any) -> Dict[str, Any]:
    data = dict(row)
    data.pop("groq_api_key", None)
    data.pop("langsmith_api_key", None)
    return data


def create_user(name: str, email: str, password_hash: str) -> Dict[str, Any]:
    user_id = str(uuid.uuid4())
    email_clean = email.strip().lower()
    now = utc_now_iso()
    with closing(get_db()) as conn, conn:
        inserted = conn.execute(
            """
            INSERT INTO users (id, name, email, password_hash, created_at)
            VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO NOTHING
            """,
            (user_id, name.strip(), email_clean, password_hash, now),
        )
        if not inserted.rowcount:
            raise DuplicateEmail()
    return {
        "id": user_id,
        "name": name.strip(),
        "email": email_clean,
        "theme_preference": "light",
        "notes_font_preference": "standard",
        "created_at": now,
    }


def get_user_by_email(email: str) -> Optional[Dict[str, Any]]:
    with closing(get_db()) as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM users WHERE lower(email) = lower(?)", (email.strip(),))
        row = cursor.fetchone()
    return _sanitize_user_row(row) if row else None


def get_user_by_id(user_id: str) -> Optional[Dict[str, Any]]:
    with closing(get_db()) as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM users WHERE id = ?", (user_id,))
        row = cursor.fetchone()
    return _sanitize_user_row(row) if row else None


def update_user_password_hash(user_id: str, new_hash: str, old_hash: str) -> None:
    with closing(get_db()) as conn, conn:
        conn.execute("UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?",
                     (new_hash, user_id, old_hash))


def update_user_preferences(
    user_id: str,
    theme_preference: Optional[str] = None,
    notes_font_preference: Optional[str] = None,
) -> Dict[str, Any]:
    with closing(get_db()) as conn, conn:
        if theme_preference in {"light", "dark"}:
            conn.execute("UPDATE users SET theme_preference = ? WHERE id = ?", (theme_preference, user_id))
        if notes_font_preference in {"standard", "handwritten"}:
            conn.execute("UPDATE users SET notes_font_preference = ? WHERE id = ?", (notes_font_preference, user_id))
    return get_user_by_id(user_id) or {}
