"""Folders, bookmarks, personal chapter notes, and practice attempt persistence."""

from __future__ import annotations

import uuid
from contextlib import closing
from typing import Any, Dict, List, Optional

from core.db.connection import get_db, utc_now_iso


# Folders


def list_folders(user_id: str) -> List[Dict[str, Any]]:
    with closing(get_db()) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT f.*, COUNT(c.id) AS chat_count
            FROM folders f
            LEFT JOIN chats c ON c.folder_id = f.id AND c.user_id = f.user_id
            WHERE f.user_id = ?
            GROUP BY f.id
            ORDER BY f.name ASC
            """,
            (user_id,),
        )
        return [dict(r) for r in cursor.fetchall()]


def create_folder(user_id: str, name: str, subject: Optional[str] = None) -> Dict[str, Any]:
    folder_id = str(uuid.uuid4())
    now = utc_now_iso()
    clean_name = name.strip()[:80]
    clean_subject = (subject or clean_name).strip()[:80]
    with closing(get_db()) as conn, conn:
        conn.execute(
            "INSERT INTO folders (id, user_id, name, subject, created_at) VALUES (?, ?, ?, ?, ?)",
            (folder_id, user_id, clean_name, clean_subject, now),
        )
    return {
        "id": folder_id,
        "user_id": user_id,
        "name": clean_name,
        "subject": clean_subject,
        "created_at": now,
        "chat_count": 0,
    }


def rename_folder(folder_id: str, user_id: str, new_name: str) -> Optional[Dict[str, Any]]:
    clean = new_name.strip()[:80]
    if not clean:
        return None
    with closing(get_db()) as conn, conn:
        row = conn.execute(
            "UPDATE folders SET name = ? WHERE id = ? AND user_id = ? RETURNING *",
            (clean, folder_id, user_id),
        ).fetchone()
    return dict(row) if row else None


def delete_folder(folder_id: str, user_id: str) -> bool:
    with closing(get_db()) as conn, conn:
        conn.execute("UPDATE chats SET folder_id = NULL WHERE folder_id = ? AND user_id = ?", (folder_id, user_id))
        cur = conn.execute("DELETE FROM folders WHERE id = ? AND user_id = ?", (folder_id, user_id))
        return cur.rowcount > 0


def ensure_subject_folder(user_id: str, subject: str) -> str:
    clean_subject = (subject or "Other Subjects").strip()[:80]
    with closing(get_db()) as conn:
        cursor = conn.cursor()
        cursor.execute(
            "SELECT id FROM folders WHERE user_id = ? AND lower(name) = lower(?) LIMIT 1",
            (user_id, clean_subject),
        )
        row = cursor.fetchone()
    if row:
        return row["id"]
    return create_folder(user_id, clean_subject, clean_subject)["id"]


# Bookmarks


def list_bookmarks(user_id: str, chat_id: Optional[str] = None) -> List[Dict[str, Any]]:
    with closing(get_db()) as conn:
        cursor = conn.cursor()
        if chat_id:
            cursor.execute(
                """
                SELECT b.*, c.title AS chat_title
                FROM bookmarks b
                JOIN chats c ON c.id = b.chat_id
                WHERE b.user_id = ? AND b.chat_id = ?
                ORDER BY b.created_at DESC
                """,
                (user_id, chat_id),
            )
        else:
            cursor.execute(
                """
                SELECT b.*, c.title AS chat_title
                FROM bookmarks b
                JOIN chats c ON c.id = b.chat_id
                WHERE b.user_id = ?
                ORDER BY b.created_at DESC
                """,
                (user_id,),
            )
        return [dict(r) for r in cursor.fetchall()]


def create_bookmark(
    user_id: str,
    chat_id: str,
    title: str,
    chapter_id: Optional[str] = None,
    concept_id: Optional[str] = None,
    note: Optional[str] = None,
    timestamp_sec: Optional[int] = None,
) -> Dict[str, Any]:
    bm_id = str(uuid.uuid4())
    now = utc_now_iso()
    clean_title = title.strip()[:160]
    with closing(get_db()) as conn, conn:
        conn.execute(
            """
            INSERT INTO bookmarks (id, user_id, chat_id, chapter_id, concept_id, title, note, timestamp_sec, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (bm_id, user_id, chat_id, chapter_id, concept_id, clean_title, note, timestamp_sec, now),
        )
    return {
        "id": bm_id,
        "user_id": user_id,
        "chat_id": chat_id,
        "chapter_id": chapter_id,
        "concept_id": concept_id,
        "title": clean_title,
        "note": note,
        "timestamp_sec": timestamp_sec,
        "created_at": now,
    }


def delete_bookmark(bookmark_id: str, user_id: str) -> bool:
    with closing(get_db()) as conn, conn:
        cur = conn.execute("DELETE FROM bookmarks WHERE id = ? AND user_id = ?", (bookmark_id, user_id))
        return cur.rowcount > 0


# Personal Notes


def list_personal_notes(user_id: str, chat_id: str) -> List[Dict[str, Any]]:
    with closing(get_db()) as conn:
        cursor = conn.cursor()
        cursor.execute(
            "SELECT * FROM personal_notes WHERE user_id = ? AND chat_id = ? ORDER BY updated_at DESC",
            (user_id, chat_id),
        )
        return [dict(r) for r in cursor.fetchall()]


def upsert_personal_note(user_id: str, chat_id: str, chapter_id: str, content: str) -> Dict[str, Any]:
    note_id = str(uuid.uuid4())
    now = utc_now_iso()
    chap = (chapter_id or "general").strip() or "general"
    with closing(get_db()) as conn, conn:
        row = conn.execute(
            """
            INSERT INTO personal_notes (id, user_id, chat_id, chapter_id, content, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, chat_id, chapter_id) DO UPDATE SET
                content = excluded.content,
                updated_at = excluded.updated_at
            RETURNING *
            """,
            (note_id, user_id, chat_id, chap, content, now),
        ).fetchone()
        return dict(row)


# Practice Attempts


def save_practice_attempt(
    user_id: str,
    chat_id: str,
    question_id: str,
    is_correct: bool,
    selected_answer: Optional[str] = None,
    concept_id: Optional[str] = None,
    needs_revision: bool = False,
) -> Dict[str, Any]:
    attempt_id = str(uuid.uuid4())
    now = utc_now_iso()
    with closing(get_db()) as conn, conn:
        conn.execute(
            """
            INSERT INTO practice_attempts (
                id, user_id, chat_id, question_id, concept_id, selected_answer,
                is_correct, needs_revision, attempted_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                attempt_id,
                user_id,
                chat_id,
                question_id,
                concept_id,
                selected_answer,
                1 if is_correct else 0,
                1 if needs_revision else 0,
                now,
            ),
        )
    return {
        "id": attempt_id,
        "user_id": user_id,
        "chat_id": chat_id,
        "question_id": question_id,
        "concept_id": concept_id,
        "selected_answer": selected_answer,
        "is_correct": is_correct,
        "needs_revision": needs_revision,
        "attempted_at": now,
    }


def list_practice_attempts(user_id: str, chat_id: Optional[str] = None) -> List[Dict[str, Any]]:
    with closing(get_db()) as conn:
        cursor = conn.cursor()
        if chat_id:
            cursor.execute(
                """
                SELECT * FROM practice_attempts
                WHERE user_id = ? AND chat_id = ?
                ORDER BY attempted_at DESC
                """,
                (user_id, chat_id),
            )
        else:
            cursor.execute(
                """
                SELECT pa.*, c.title AS chat_title
                FROM practice_attempts pa
                JOIN chats c ON c.id = pa.chat_id
                WHERE pa.user_id = ?
                ORDER BY pa.attempted_at DESC
                """,
                (user_id,),
            )
        rows = []
        for r in cursor.fetchall():
            item = dict(r)
            item["is_correct"] = bool(item.get("is_correct"))
            item["needs_revision"] = bool(item.get("needs_revision"))
            rows.append(item)
        return rows
