"""One-time, all-or-nothing SQLite import. Run `python scripts/migrate_postgres.py --help`."""

from __future__ import annotations

import argparse
import sqlite3
import sys
import tempfile
from contextlib import closing, contextmanager
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from core import db



TABLES = (
    "users",
    "folders",
    "chats",
    "messages",
    "bookmarks",
    "personal_notes",
    "practice_attempts",
    "generation_jobs",
    "job_checkpoints",
    "note_diagrams",
    "lecture_cache",
    "usage_records",
    "gemini_video_usage",
)
EXCLUDED = {"groq_api_key", "langsmith_api_key", "upload_path"}
MARKER = "004_sqlite_import"


class ImportConflict(Exception):
    """Raised when the source snapshot or destination state prevents a safe import."""


@contextmanager
def snapshot(path: Path):
    """Include committed WAL changes and upgrade only a disposable working copy."""
    with tempfile.TemporaryDirectory() as tmp, closing(sqlite3.connect(Path(tmp) / "snapshot.db")) as copy:
        with closing(sqlite3.connect(path.resolve(strict=True).as_uri() + "?mode=ro", uri=True)) as source:
            source.backup(copy)
        copy.row_factory = sqlite3.Row
        tables = {r[0] for r in copy.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not {"users", "chats", "messages"} <= tables:
            raise ImportConflict("Expected a NotesGen SQLite database.")
        if copy.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ImportConflict("SQLite integrity check failed.")
        with copy:
            db.initialize_schema(copy)
        if copy.execute("PRAGMA foreign_key_check").fetchone():
            raise ImportConflict("SQLite contains broken references.")
        if copy.execute(
            """SELECT 1 FROM generation_jobs j LEFT JOIN job_checkpoints c ON c.job_id=j.id
               WHERE j.source_type='upload' AND j.status NOT IN ('FAILED','CANCELLED','COMPLETED')
               AND COALESCE(c.transcript,'')=''"""
        ).fetchone():
            raise ImportConflict("Finish or cancel pending uploads before importing.")
        if copy.execute("SELECT 1 FROM users GROUP BY lower(email) HAVING count(*)>1").fetchone():
            raise ImportConflict("Resolve duplicate account emails in the source.")
        yield copy


def copy_records(source, target) -> None:
    """The caller owns the target transaction. Only known application columns are copied."""
    if target.execute("SELECT 1 FROM schema_migrations WHERE id=?", (MARKER,)).fetchone():
        raise ImportConflict("This destination has already imported a SQLite database.")
    for table in TABLES:
        allowed = db._table_columns(target.cursor(), table) - EXCLUDED
        cols = sorted(db._table_columns(source.cursor(), table) & allowed)
        fields = ", ".join(cols)
        placeholders = ", ".join("?" for _ in cols)
        statement = f"INSERT INTO {table} ({fields}) VALUES ({placeholders})"
        before = target.execute(f"SELECT count(*) AS n FROM {table}").fetchone()["n"]
        inserted = 0
        for row in source.execute(f"SELECT {fields} FROM {table}"):
            if table == "users":
                existing = target.execute(
                    "SELECT id,email FROM users WHERE id=? OR lower(email)=lower(?)",
                    (row["id"], row["email"]),
                ).fetchall()
                if existing:
                    if len(existing) != 1 or existing[0]["id"] != row["id"] or existing[0]["email"] != row["email"]:
                        raise ImportConflict("Account ID or email conflict. No accounts were merged.")
                    # Never replace a PostgreSQL password with a potentially stale local hash.
                    target.execute(
                        """UPDATE users SET theme_preference=?, notes_font_preference=?,
                           created_at=? WHERE id=?""",
                        (row["theme_preference"], row["notes_font_preference"], row["created_at"], row["id"]),
                    )
                    continue
            target.execute(statement, tuple(row))
            inserted += 1
        after = target.execute(f"SELECT count(*) AS n FROM {table}").fetchone()["n"]
        if after != before + inserted:
            raise ImportConflict(f"Row count mismatch in {table}.")
    db._record_migration(target.cursor(), MARKER, "Imported NotesGen SQLite snapshot")


def migrate(source, apply: bool = False) -> None:
    if not db.postgres_enabled():
        raise ImportConflict("Set DATABASE_URL to the target PostgreSQL database.")
    with db.get_db() as target:
        db.initialize_schema(target)
        copy_records(source, target)
        if not apply:
            target.rollback()


def main() -> None:
    parser = argparse.ArgumentParser(description="Import an offline NotesGen backup into DATABASE_URL.")
    parser.add_argument("sqlite_file", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check-source", action="store_true", help="Only validate the SQLite backup.")
    mode.add_argument("--apply", action="store_true", help="Commit the import. Default runs a rollback rehearsal.")
    args = parser.parse_args()
    try:
        with snapshot(args.sqlite_file) as source:
            for table in TABLES:
                print(table, source.execute(f"SELECT count(*) FROM {table}").fetchone()[0])
            if not args.check_source:
                migrate(source, args.apply)
                print("Import committed." if args.apply else "Rehearsal passed. All destination changes rolled back.")
    except ImportConflict as exc:
        parser.exit(1, f"{exc}\n")
    except Exception as exc:
        # PostgreSQL exception details can include private row contents.
        parser.exit(1, f"Import failed ({type(exc).__name__}). Check connectivity, permissions and conflicts.\n")


if __name__ == "__main__":
    main()
