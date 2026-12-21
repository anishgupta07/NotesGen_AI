"""Lectures (chats), doubt-tutor messages, concept flow diagrams, and saved note diagrams."""

from __future__ import annotations

import json
import uuid
from contextlib import closing
from typing import Any, Dict, List, Optional

from core.db.connection import begin_write, get_db, utc_now_iso
from core.db.library import ensure_subject_folder


def _decode_json_field(raw: Optional[str]) -> Any:
    if not raw:
        return None
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return None


def _hydrate_chat_dict(row_dict: Dict[str, Any]) -> Dict[str, Any]:
    for field in ("structured_notes", "revision_notes", "practice_questions", "source_metadata", "coverage_report"):
        row_dict[field] = _decode_json_field(row_dict.get(field))
    row_dict["progress"] = _decode_json_field(row_dict.pop("progress_json", None)) or {
        "understood_chapters": [],
    }
    return row_dict


def _finalize_generation_job(
    conn: Any,
    chat_id: str,
    user_id: str,
    generation_job_id: str,
    structured_notes: Optional[Dict[str, Any]],
    usage: Optional[Dict[str, Any]],
    now: str,
) -> None:
    """Publish the completed lecture, quota charge, and terminal job status in one commit."""
    chapter_count = len((structured_notes or {}).get("chapters", []))
    changed = conn.execute(
        """UPDATE generation_jobs SET status='COMPLETED', chat_id=?, updated_at=?,
           current_step='Notes ready', completed_chapters=?, total_chapters=?, partial_result_json=NULL
           WHERE id=? AND user_id=? AND status='BUILDING_RAG_INDEX'""",
        (chat_id, now, chapter_count, chapter_count, generation_job_id, user_id),
    ).rowcount
    if not changed:
        raise ValueError("Generation was cancelled or already finalized.")
    details = usage or {}
    conn.execute(
        """INSERT INTO usage_records (id,user_id,date_key,action_type,tokens_used,duration_seconds,
           provider,model,created_at) VALUES (?,?,CAST(CURRENT_DATE AS TEXT),?,0,?,?,?,?)""",
        (
            generation_job_id,
            user_id,
            details.get("action", "generation"),
            details.get("duration", 0),
            details.get("provider"),
            details.get("model"),
            now,
        ),
    )
    conn.execute("DELETE FROM job_checkpoints WHERE job_id=?", (generation_job_id,))


def create_chat(
    user_id: str,
    title: str,
    video_url: str,
    language: str,
    note_style: str,
    notes: str,
    transcript: str,
    subject: str = "General",
    folder_id: Optional[str] = None,
    schema_version: int = 2,
    structured_notes: Optional[Dict[str, Any]] = None,
    revision_notes: Optional[List[Dict[str, Any]]] = None,
    practice_questions: Optional[List[Dict[str, Any]]] = None,
    source_type: str = "youtube",
    source_metadata: Optional[Dict[str, Any]] = None,
    coverage_report: Optional[Dict[str, Any]] = None,
    generation_job_id: Optional[str] = None,
    usage: Optional[Dict[str, Any]] = None,
    chat_id: Optional[str] = None,
) -> Dict[str, Any]:
    chat_id = chat_id or str(uuid.uuid4())
    now = utc_now_iso()
    if not folder_id and subject:
        folder_id = ensure_subject_folder(user_id, subject)

    with closing(get_db()) as conn, conn:
        conn.execute(
            """
            INSERT INTO chats (
                id, user_id, folder_id, title, video_url, language, note_style,
                subject, schema_version, notes, structured_notes, revision_notes,
                practice_questions, transcript, source_type, source_metadata,
                coverage_report, progress_json, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                chat_id,
                user_id,
                folder_id,
                title,
                video_url,
                language,
                note_style,
                subject or "General",
                schema_version,
                notes,
                json.dumps(structured_notes, ensure_ascii=False) if structured_notes else None,
                json.dumps(revision_notes, ensure_ascii=False) if revision_notes is not None else None,
                json.dumps(practice_questions, ensure_ascii=False) if practice_questions is not None else None,
                transcript,
                source_type,
                json.dumps(source_metadata, ensure_ascii=False) if source_metadata else None,
                json.dumps(coverage_report, ensure_ascii=False) if coverage_report else None,
                json.dumps({"understood_chapters": []}),
                now,
                now,
            ),
        )
        if generation_job_id:
            _finalize_generation_job(conn, chat_id, user_id, generation_job_id, structured_notes, usage, now)

    return {
        "id": chat_id,
        "user_id": user_id,
        "folder_id": folder_id,
        "title": title,
        "video_url": video_url,
        "language": language,
        "note_style": note_style,
        "subject": subject or "General",
        "schema_version": schema_version,
        "notes": notes,
        "structured_notes": structured_notes,
        "revision_notes": revision_notes,
        "practice_questions": practice_questions,
        "transcript": transcript,
        "source_type": source_type,
        "source_metadata": source_metadata,
        "coverage_report": coverage_report,
        "last_chapter_id": None,
        "progress": {"understood_chapters": []},
        "created_at": now,
        "updated_at": now,
        "messages": [],
    }


def get_all_chats(user_id: Optional[str] = None, search: Optional[str] = None) -> List[Dict[str, Any]]:
    """Retrieve chat summaries belonging strictly to this user."""
    params: List[Any] = []
    where = []
    if user_id:
        where.append("user_id = ?")
        params.append(user_id)
    if search and search.strip():
        like = f"%{search.strip()}%"
        where.append("(lower(title) LIKE lower(?) OR lower(notes) LIKE lower(?) OR lower(subject) LIKE lower(?))")
        params.extend([like, like, like])

    where_sql = ("WHERE " + " AND ".join(where)) if where else ""
    with closing(get_db()) as conn:
        cursor = conn.cursor()
        cursor.execute(
            f"""
            SELECT id, user_id, folder_id, title, video_url, language, note_style,
                   subject, schema_version, source_type, last_chapter_id, progress_json,
                   coverage_report, created_at, updated_at
            FROM chats
            {where_sql}
            ORDER BY COALESCE(updated_at, created_at) DESC
            """,
            tuple(params),
        )
        rows = []
        for r in cursor.fetchall():
            item = dict(r)
            item["progress"] = _decode_json_field(item.pop("progress_json", None)) or {"understood_chapters": []}
            item["coverage_report"] = _decode_json_field(item.get("coverage_report"))
            rows.append(item)
        return rows


def chat_exists(chat_id: str, user_id: str) -> bool:
    with closing(get_db()) as conn:
        row = conn.execute(
            "SELECT 1 FROM chats WHERE id = ? AND user_id = ?",
            (chat_id, user_id),
        ).fetchone()
    return row is not None


def _find_concept(doc: Dict[str, Any], concept_id: str) -> Optional[Dict[str, Any]]:
    return next(
        (
            concept
            for chapter in doc.get("chapters", [])
            for concept in chapter.get("concepts", [])
            if concept.get("id") == concept_id
        ),
        None,
    )


def get_chat(chat_id: str, user_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """Retrieve full chat details, optionally validating ownership."""
    with closing(get_db()) as conn:
        cursor = conn.cursor()
        if user_id:
            cursor.execute("SELECT * FROM chats WHERE id = ? AND user_id = ?", (chat_id, user_id))
        else:
            cursor.execute("SELECT * FROM chats WHERE id = ?", (chat_id,))
        row = cursor.fetchone()
        if not row:
            return None

        chat = _hydrate_chat_dict(dict(row))
        cursor.execute(
            """
            SELECT id, chat_id, role, content, created_at
            FROM messages
            WHERE chat_id = ?
            ORDER BY created_at ASC
            """,
            (chat_id,),
        )
        chat["messages"] = [dict(m) for m in cursor.fetchall()]
        chat["diagrams"] = {}
        for r in conn.execute("SELECT concept_id, diagram FROM note_diagrams WHERE chat_id=?", (chat_id,)):
            parsed = _decode_json_field(r["diagram"])
            if parsed is not None:
                chat["diagrams"][r["concept_id"]] = parsed
        return chat


def save_concept_flow(
    chat_id: str,
    user_id: str,
    concept_id: str,
    index: Optional[int],
    block: Dict[str, Any],
) -> Optional[List[Dict[str, Any]]]:
    with closing(get_db()) as conn, conn:
        begin_write(conn)
        row = conn.execute(
            "SELECT structured_notes FROM chats WHERE id=? AND user_id=?",
            (chat_id, user_id),
        ).fetchone()
        if not row:
            return None
        doc = _decode_json_field(row["structured_notes"]) or {}
        concept = _find_concept(doc, concept_id)
        if not concept:
            return None
        blocks = concept.setdefault("blocks", [])
        if index is None:
            if any(b.get("flow") for b in blocks):
                return None
            blocks.append(block)
        elif index < len(blocks) and blocks[index].get("flow"):
            blocks[index] = {**blocks[index], **block}
        else:
            return None
        conn.execute(
            "UPDATE chats SET structured_notes=? WHERE id=? AND user_id=?",
            (json.dumps(doc, ensure_ascii=False), chat_id, user_id),
        )
        return blocks


def save_note_diagram(chat_id: str, user_id: str, concept_id: str, diagram: Optional[dict]) -> bool:
    with closing(get_db()) as conn, conn:
        begin_write(conn)
        row = conn.execute(
            "SELECT structured_notes FROM chats WHERE id=? AND user_id=?",
            (chat_id, user_id),
        ).fetchone()
        doc = _decode_json_field(row["structured_notes"]) if row else None
        if not doc or not _find_concept(doc, concept_id):
            return False
        if diagram is None:
            conn.execute("DELETE FROM note_diagrams WHERE chat_id=? AND concept_id=?", (chat_id, concept_id))
        else:
            conn.execute(
                """INSERT INTO note_diagrams VALUES (?,?,?)
                   ON CONFLICT(chat_id,concept_id) DO UPDATE SET diagram=excluded.diagram""",
                (chat_id, concept_id, json.dumps(diagram)),
            )
        return True


def update_chat_metadata(
    chat_id: str,
    user_id: str,
    title: Optional[str] = None,
    subject: Optional[str] = None,
    folder_id: Optional[str] = None,
    last_chapter_id: Optional[str] = None,
    progress: Optional[Dict[str, Any]] = None,
    revision_notes: Optional[List[Dict[str, Any]]] = None,
    practice_questions: Optional[List[Dict[str, Any]]] = None,
) -> Optional[Dict[str, Any]]:
    updates: List[str] = []
    params: List[Any] = []
    if title is not None and title.strip():
        updates.append("title = ?")
        params.append(title.strip()[:140])
    if subject is not None and subject.strip():
        updates.append("subject = ?")
        params.append(subject.strip()[:80])
    if folder_id is not None:
        updates.append("folder_id = ?")
        params.append(folder_id or None)
    if last_chapter_id is not None:
        updates.append("last_chapter_id = ?")
        params.append(last_chapter_id)
    if progress is not None:
        updates.append("progress_json = ?")
        params.append(json.dumps(progress, ensure_ascii=False))
    if revision_notes is not None:
        updates.append("revision_notes = ?")
        params.append(json.dumps(revision_notes, ensure_ascii=False))
    if practice_questions is not None:
        updates.append("practice_questions = ?")
        params.append(json.dumps(practice_questions, ensure_ascii=False))

    if not updates:
        return get_chat(chat_id, user_id=user_id)

    updates.append("updated_at = ?")
    params.append(utc_now_iso())
    params.extend([chat_id, user_id])

    with closing(get_db()) as conn, conn:
        cur = conn.execute(
            f"UPDATE chats SET {', '.join(updates)} WHERE id = ? AND user_id = ?",
            tuple(params),
        )
        ok = cur.rowcount > 0
    return get_chat(chat_id, user_id=user_id) if ok else None


def add_message(chat_id: str, role: str, content: str) -> Dict[str, Any]:
    msg_id = str(uuid.uuid4())
    now = utc_now_iso()
    with closing(get_db()) as conn, conn:
        conn.execute(
            """
            INSERT INTO messages (id, chat_id, role, content, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (msg_id, chat_id, role, content, now),
        )
        conn.execute("UPDATE chats SET updated_at = ? WHERE id = ?", (now, chat_id))
    return {
        "id": msg_id,
        "chat_id": chat_id,
        "role": role,
        "content": content,
        "created_at": now,
    }


def delete_chat(chat_id: str, user_id: Optional[str] = None) -> bool:
    with closing(get_db()) as conn, conn:
        if user_id:
            cur = conn.execute("DELETE FROM chats WHERE id = ? AND user_id = ?", (chat_id, user_id))
        else:
            cur = conn.execute("DELETE FROM chats WHERE id = ?", (chat_id,))
        return cur.rowcount > 0
