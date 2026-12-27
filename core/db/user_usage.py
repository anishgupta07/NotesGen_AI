"""Daily usage and atomic chat-quota reservation queries."""

from __future__ import annotations

import uuid
from contextlib import closing
from datetime import datetime, timezone
from typing import Optional

from core.config import get_settings, is_owner_id
from core.db.connection import begin_write, get_db, utc_now_iso


def _utc_date_key() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def reserve_chat_usage(user_id: str) -> Optional[str]:
    reservation = str(uuid.uuid4())
    today = _utc_date_key()
    with closing(get_db()) as conn, conn:
        begin_write(conn)
        used = conn.execute(
            "SELECT COUNT(*) AS n FROM usage_records WHERE user_id=? AND date_key=? AND action_type='chat'",
            (user_id, today),
        ).fetchone()["n"]
        if not is_owner_id(user_id) and used >= get_settings().daily_chat_limit:
            return None
        conn.execute(
            """INSERT INTO usage_records (id, user_id, date_key, action_type, tokens_used, duration_seconds,
                                          provider, created_at)
               VALUES (?, ?, ?, 'chat', 0, 0, 'rag', ?)""",
            (reservation, user_id, today, utc_now_iso()),
        )
    return reservation


def release_chat_usage(reservation: str) -> None:
    with closing(get_db()) as conn, conn:
        conn.execute("DELETE FROM usage_records WHERE id=? AND action_type='chat'", (reservation,))


def record_usage(
    user_id: str,
    action_type: str,
    tokens_used: int = 0,
    duration_seconds: int = 0,
    provider: Optional[str] = None,
    model: Optional[str] = None,
) -> None:
    with closing(get_db()) as conn, conn:
        conn.execute(
            """
            INSERT INTO usage_records (
                id, user_id, date_key, action_type, tokens_used, duration_seconds,
                provider, model, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                user_id,
                _utc_date_key(),
                action_type,
                max(0, int(tokens_used)),
                max(0, int(duration_seconds)),
                provider,
                model,
                utc_now_iso(),
            ),
        )


def get_daily_usage_count(user_id: str, action_type: str, date_key: Optional[str] = None) -> int:
    target_date = date_key or _utc_date_key()
    with closing(get_db()) as conn:
        cursor = conn.cursor()
        cursor.execute(
            "SELECT COUNT(*) AS cnt FROM usage_records WHERE user_id = ? AND date_key = ? AND action_type = ?",
            (user_id, target_date, action_type),
        )
        row = cursor.fetchone()
    return int(row["cnt"]) if row else 0
