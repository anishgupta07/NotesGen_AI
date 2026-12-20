"""SQLite (WAL mode) persistence layer and safe non-destructive migrations for NotesGen AI 2.0."""

from __future__ import annotations

from contextlib import closing
import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from core.config import get_settings


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_db_path() -> Path:
    settings = get_settings()
    settings.ensure_directories()
    return settings.data_dir / "notesgen.db"


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(get_db_path(), timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def _table_columns(cursor: sqlite3.Cursor, table_name: str) -> set[str]:
    cursor.execute(f"PRAGMA table_info({table_name})")
    return {row["name"] for row in cursor.fetchall()}


def _has_migration(cursor: sqlite3.Cursor, migration_id: str) -> bool:
    cursor.execute("SELECT 1 FROM schema_migrations WHERE id = ?", (migration_id,))
    return cursor.fetchone() is not None


def _record_migration(cursor: sqlite3.Cursor, migration_id: str, description: str) -> None:
    cursor.execute(
        "INSERT OR IGNORE INTO schema_migrations (id, description, applied_at) VALUES (?, ?, ?)",
        (migration_id, description, _utc_now_iso()),
    )


def init_db() -> None:
    """Create tables and run safe, idempotent schema migrations without losing user data."""
    conn = get_db()
    with conn:
        cursor = conn.cursor()

        # Migration tracking
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS schema_migrations (
                id TEXT PRIMARY KEY,
                description TEXT NOT NULL,
                applied_at TEXT NOT NULL
            )
            """
        )

        # Users table (legacy BYOK columns remain nullable if present, never exposed)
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
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_users_email ON users (email)")

        user_cols = _table_columns(cursor, "users")
        if "theme_preference" not in user_cols:
            cursor.execute("ALTER TABLE users ADD COLUMN theme_preference TEXT DEFAULT 'light'")
        if "notes_font_preference" not in user_cols:
            cursor.execute("ALTER TABLE users ADD COLUMN notes_font_preference TEXT DEFAULT 'standard'")

        # Folders (Subjects / Courses)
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

        # Chats / Lectures table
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
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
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

        # Messages table
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                chat_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (chat_id) REFERENCES chats (id) ON DELETE CASCADE
            )
            """
        )
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_messages_chat_id ON messages (chat_id)")

        # Bookmarks table (concept or timestamp bookmarks)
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

        # Personal user notes per lecture/chapter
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

        # Practice attempts & spaced-revision flags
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

        # Persistent background generation jobs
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
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS job_checkpoints (
                job_id TEXT PRIMARY KEY REFERENCES generation_jobs(id) ON DELETE CASCADE,
                upload_path TEXT, transcript TEXT, plan TEXT
            )
        """)
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_queue ON generation_jobs(status, created_at)")
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS note_diagrams (
                chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
                concept_id TEXT NOT NULL,
                diagram TEXT NOT NULL,
                PRIMARY KEY (chat_id, concept_id)
            )
        """)
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_jobs_user_status ON generation_jobs (user_id, status)")

        # Multi-layer lecture cache (public/non-personal lecture data only)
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

        # Usage & quota tracking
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
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_usage_user_date ON usage_records (user_id, date_key, action_type)")

        # One-time migration: purge any previously stored BYOK API keys while preserving accounts/notes/chats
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

    conn.close()


# ─── User CRUD ─────────────────────────────────────────────────────────────────


def _sanitize_user_row(row: sqlite3.Row | dict) -> Dict[str, Any]:
    d = dict(row)
    d.pop("groq_api_key", None)
    d.pop("langsmith_api_key", None)
    return d


def create_user(name: str, email: str, password_hash: str) -> Dict[str, Any]:
    user_id = str(uuid.uuid4())
    email_clean = email.strip().lower()
    now = _utc_now_iso()
    conn = get_db()
    with conn:
        conn.execute(
            """
            INSERT INTO users (id, name, email, password_hash, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (user_id, name.strip(), email_clean, password_hash, now),
        )
    conn.close()
    return {
        "id": user_id,
        "name": name.strip(),
        "email": email_clean,
        "theme_preference": "light",
        "notes_font_preference": "standard",
        "created_at": now,
    }


def get_user_by_email(email: str) -> Optional[Dict[str, Any]]:
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM users WHERE lower(email) = lower(?)", (email.strip(),))
    row = cursor.fetchone()
    conn.close()
    return _sanitize_user_row(row) if row else None


def get_user_by_id(user_id: str) -> Optional[Dict[str, Any]]:
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM users WHERE id = ?", (user_id,))
    row = cursor.fetchone()
    conn.close()
    return _sanitize_user_row(row) if row else None


def update_user_password_hash(user_id: str, new_hash: str) -> None:
    conn = get_db()
    with conn:
        conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (new_hash, user_id))
    conn.close()


def update_user_preferences(
    user_id: str,
    theme_preference: Optional[str] = None,
    notes_font_preference: Optional[str] = None,
) -> Dict[str, Any]:
    conn = get_db()
    with conn:
        if theme_preference in {"light", "dark"}:
            conn.execute("UPDATE users SET theme_preference = ? WHERE id = ?", (theme_preference, user_id))
        if notes_font_preference in {"standard", "handwritten"}:
            conn.execute("UPDATE users SET notes_font_preference = ? WHERE id = ?", (notes_font_preference, user_id))
    conn.close()
    return get_user_by_id(user_id) or {}


# ─── Folders CRUD ──────────────────────────────────────────────────────────────


def list_folders(user_id: str) -> List[Dict[str, Any]]:
    conn = get_db()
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
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return rows


def create_folder(user_id: str, name: str, subject: Optional[str] = None) -> Dict[str, Any]:
    folder_id = str(uuid.uuid4())
    now = _utc_now_iso()
    clean_name = name.strip()[:80]
    clean_subject = (subject or clean_name).strip()[:80]
    conn = get_db()
    with conn:
        conn.execute(
            "INSERT INTO folders (id, user_id, name, subject, created_at) VALUES (?, ?, ?, ?, ?)",
            (folder_id, user_id, clean_name, clean_subject, now),
        )
    conn.close()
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
    conn = get_db()
    with conn:
        cur = conn.execute(
            "UPDATE folders SET name = ?, subject = ? WHERE id = ? AND user_id = ?",
            (clean, clean, folder_id, user_id),
        )
        if cur.rowcount == 0:
            conn.close()
            return None
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM folders WHERE id = ? AND user_id = ?", (folder_id, user_id))
        row = cursor.fetchone()
    conn.close()
    return dict(row) if row else None


def delete_folder(folder_id: str, user_id: str) -> bool:
    conn = get_db()
    with conn:
        conn.execute("UPDATE chats SET folder_id = NULL WHERE folder_id = ? AND user_id = ?", (folder_id, user_id))
        cur = conn.execute("DELETE FROM folders WHERE id = ? AND user_id = ?", (folder_id, user_id))
        deleted = cur.rowcount > 0
    conn.close()
    return deleted


def ensure_subject_folder(user_id: str, subject: str) -> str:
    clean_subject = (subject or "Other Subjects").strip()[:80]
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT id FROM folders WHERE user_id = ? AND lower(name) = lower(?) LIMIT 1",
        (user_id, clean_subject),
    )
    row = cursor.fetchone()
    conn.close()
    if row:
        return row["id"]
    return create_folder(user_id, clean_subject, clean_subject)["id"]


# ─── Multi-Tenant Chats / Lectures CRUD ────────────────────────────────────────


def _decode_json_field(raw: Optional[str]) -> Any:
    if not raw:
        return None
    try:
        return json.loads(raw)
    except Exception:
        return None


def _hydrate_chat_dict(row_dict: Dict[str, Any]) -> Dict[str, Any]:
    row_dict["structured_notes"] = _decode_json_field(row_dict.get("structured_notes"))
    row_dict["revision_notes"] = _decode_json_field(row_dict.get("revision_notes"))
    row_dict["practice_questions"] = _decode_json_field(row_dict.get("practice_questions"))
    row_dict["source_metadata"] = _decode_json_field(row_dict.get("source_metadata"))
    row_dict["coverage_report"] = _decode_json_field(row_dict.get("coverage_report"))
    row_dict["progress"] = _decode_json_field(row_dict.pop("progress_json", None)) or {
        "understood_chapters": [],
    }
    return row_dict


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
    now = _utc_now_iso()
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
            # One commit publishes the lecture, its quota charge, and terminal status.
            count = len((structured_notes or {}).get("chapters", []))
            changed = conn.execute(
                """UPDATE generation_jobs SET status='COMPLETED', chat_id=?, updated_at=?,
                   current_step='Notes ready', completed_chapters=?, total_chapters=?, partial_result_json=NULL
                   WHERE id=? AND user_id=? AND status='BUILDING_RAG_INDEX'""",
                (chat_id, now, count, count, generation_job_id, user_id),
            ).rowcount
            if not changed:
                raise ValueError("Generation was cancelled or already finalized.")
            details = usage or {}
            conn.execute(
                """INSERT INTO usage_records (id,user_id,date_key,action_type,tokens_used,duration_seconds,
                   provider,model,created_at) VALUES (?,?,date('now'),?,0,?,?,?,?)""",
                (generation_job_id, user_id, details.get("action", "generation"), details.get("duration", 0),
                 details.get("provider"), details.get("model"), now),
            )
            conn.execute("DELETE FROM job_checkpoints WHERE job_id=?", (generation_job_id,))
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
    conn = get_db()
    cursor = conn.cursor()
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
        d = dict(r)
        d["progress"] = _decode_json_field(d.pop("progress_json", None)) or {"understood_chapters": []}
        d["coverage_report"] = _decode_json_field(d.get("coverage_report"))
        rows.append(d)
    conn.close()
    return rows


def get_chat(chat_id: str, user_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """Retrieve full chat details, optionally validating ownership."""
    conn = get_db()
    cursor = conn.cursor()
    if user_id:
        cursor.execute("SELECT * FROM chats WHERE id = ? AND user_id = ?", (chat_id, user_id))
    else:
        cursor.execute("SELECT * FROM chats WHERE id = ?", (chat_id,))
    row = cursor.fetchone()
    if not row:
        conn.close()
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
    chat["diagrams"] = {r["concept_id"]: json.loads(r["diagram"]) for r in conn.execute(
        "SELECT concept_id, diagram FROM note_diagrams WHERE chat_id=?", (chat_id,)
    )}
    conn.close()
    return chat


def save_concept_flow(chat_id, user_id, concept_id, index, block):
    with closing(get_db()) as conn, conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT structured_notes FROM chats WHERE id=? AND user_id=?",
                           (chat_id, user_id)).fetchone()
        if not row:
            return None
        doc = json.loads(row[0] or "{}") or {}
        for chapter in doc.get("chapters", []):
            for concept in chapter.get("concepts", []):
                if concept.get("id") != concept_id:
                    continue
                blocks = concept.setdefault("blocks", [])
                if index is None:
                    if any(b.get("flow") for b in blocks):
                        return None
                    blocks.append(block)
                elif index < len(blocks) and blocks[index].get("flow"):
                    blocks[index] = {**blocks[index], **block}
                else:
                    return None
                conn.execute("UPDATE chats SET structured_notes=? WHERE id=? AND user_id=?",
                             (json.dumps(doc, ensure_ascii=False), chat_id, user_id))
                return blocks


def save_note_diagram(chat_id: str, user_id: str, concept_id: str, diagram: Optional[dict]) -> bool:
    with closing(get_db()) as conn, conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT structured_notes FROM chats WHERE id=? AND user_id=?",
                           (chat_id, user_id)).fetchone()
        if not row or not any(
            c.get("id") == concept_id for chapter in (json.loads(row[0] or "{}") or {}).get("chapters", [])
            for c in chapter.get("concepts", [])
        ):
            return False
        if diagram is None:
            conn.execute("DELETE FROM note_diagrams WHERE chat_id=? AND concept_id=?", (chat_id, concept_id))
        else:
            conn.execute("""INSERT INTO note_diagrams VALUES (?,?,?)
                ON CONFLICT(chat_id,concept_id) DO UPDATE SET diagram=excluded.diagram""",
                (chat_id, concept_id, json.dumps(diagram)))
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
    params.append(_utc_now_iso())
    params.extend([chat_id, user_id])

    conn = get_db()
    with conn:
        cur = conn.execute(
            f"UPDATE chats SET {', '.join(updates)} WHERE id = ? AND user_id = ?",
            tuple(params),
        )
        ok = cur.rowcount > 0
    conn.close()
    return get_chat(chat_id, user_id=user_id) if ok else None


def add_message(chat_id: str, role: str, content: str) -> Dict[str, Any]:
    msg_id = str(uuid.uuid4())
    now = _utc_now_iso()
    conn = get_db()
    with conn:
        conn.execute(
            """
            INSERT INTO messages (id, chat_id, role, content, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (msg_id, chat_id, role, content, now),
        )
        conn.execute("UPDATE chats SET updated_at = ? WHERE id = ?", (now, chat_id))
    conn.close()
    return {
        "id": msg_id,
        "chat_id": chat_id,
        "role": role,
        "content": content,
        "created_at": now,
    }


def delete_chat(chat_id: str, user_id: Optional[str] = None) -> bool:
    conn = get_db()
    with conn:
        if user_id:
            cur = conn.execute("DELETE FROM chats WHERE id = ? AND user_id = ?", (chat_id, user_id))
        else:
            cur = conn.execute("DELETE FROM chats WHERE id = ?", (chat_id,))
        deleted = cur.rowcount > 0
    conn.close()
    return deleted


# ─── Bookmarks, Personal Notes & Practice Attempts ────────────────────────────


def list_bookmarks(user_id: str, chat_id: Optional[str] = None) -> List[Dict[str, Any]]:
    conn = get_db()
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
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return rows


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
    now = _utc_now_iso()
    conn = get_db()
    with conn:
        conn.execute(
            """
            INSERT INTO bookmarks (id, user_id, chat_id, chapter_id, concept_id, title, note, timestamp_sec, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (bm_id, user_id, chat_id, chapter_id, concept_id, title.strip()[:160], note, timestamp_sec, now),
        )
    conn.close()
    return {
        "id": bm_id,
        "user_id": user_id,
        "chat_id": chat_id,
        "chapter_id": chapter_id,
        "concept_id": concept_id,
        "title": title.strip()[:160],
        "note": note,
        "timestamp_sec": timestamp_sec,
        "created_at": now,
    }


def delete_bookmark(bookmark_id: str, user_id: str) -> bool:
    conn = get_db()
    with conn:
        cur = conn.execute("DELETE FROM bookmarks WHERE id = ? AND user_id = ?", (bookmark_id, user_id))
        deleted = cur.rowcount > 0
    conn.close()
    return deleted


def list_personal_notes(user_id: str, chat_id: str) -> List[Dict[str, Any]]:
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT * FROM personal_notes WHERE user_id = ? AND chat_id = ? ORDER BY updated_at DESC",
        (user_id, chat_id),
    )
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return rows


def upsert_personal_note(user_id: str, chat_id: str, chapter_id: str, content: str) -> Dict[str, Any]:
    note_id = str(uuid.uuid4())
    now = _utc_now_iso()
    chap = (chapter_id or "general").strip() or "general"
    conn = get_db()
    with conn:
        conn.execute(
            """
            INSERT INTO personal_notes (id, user_id, chat_id, chapter_id, content, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, chat_id, chapter_id) DO UPDATE SET
                content = excluded.content,
                updated_at = excluded.updated_at
            """,
            (note_id, user_id, chat_id, chap, content, now),
        )
        cursor = conn.cursor()
        cursor.execute(
            "SELECT * FROM personal_notes WHERE user_id = ? AND chat_id = ? AND chapter_id = ?",
            (user_id, chat_id, chap),
        )
        row = dict(cursor.fetchone())
    conn.close()
    return row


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
    now = _utc_now_iso()
    conn = get_db()
    with conn:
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
    conn.close()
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
    conn = get_db()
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
        d = dict(r)
        d["is_correct"] = bool(d.get("is_correct"))
        d["needs_revision"] = bool(d.get("needs_revision"))
        rows.append(d)
    conn.close()
    return rows


# ─── Usage Records ─────────────────────────────────────────────────────────────


def reserve_chat_usage(user_id: str) -> Optional[str]:
    reservation = str(uuid.uuid4())
    with closing(get_db()) as conn, conn:
        conn.execute("BEGIN IMMEDIATE")
        used = conn.execute(
            "SELECT COUNT(*) FROM usage_records WHERE user_id=? AND date_key=date('now') AND action_type='chat'",
            (user_id,),
        ).fetchone()[0]
        if used >= get_settings().daily_chat_limit:
            return None
        conn.execute(
            """INSERT INTO usage_records (id, user_id, date_key, action_type, tokens_used, duration_seconds,
                                          provider, created_at) VALUES (?, ?, date('now'), 'chat', 0, 0, 'rag', ?)""",
            (reservation, user_id, _utc_now_iso()),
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
    date_key = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    conn = get_db()
    with conn:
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
                date_key,
                action_type,
                max(0, int(tokens_used)),
                max(0, int(duration_seconds)),
                provider,
                model,
                _utc_now_iso(),
            ),
        )
    conn.close()


def get_daily_usage_count(user_id: str, action_type: str, date_key: Optional[str] = None) -> int:
    target_date = date_key or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT COUNT(*) AS cnt FROM usage_records WHERE user_id = ? AND date_key = ? AND action_type = ?",
        (user_id, target_date, action_type),
    )
    row = cursor.fetchone()
    conn.close()
    return int(row["cnt"]) if row else 0


# Initialize DB upon import
init_db()
