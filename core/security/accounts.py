"""Optional persistent account store for hosts with disposable local disks."""

from contextlib import closing, contextmanager
import os
import uuid

from core import db
from core.security.auth import needs_password_rehash, verify_password, hash_password


class AccountUnavailable(Exception):
    pass


class ExistingAccount(Exception):
    pass


def enabled():
    # The old split store is only used on deployments that have not switched yet.
    return not db.postgres_enabled() and bool(os.getenv("ACCOUNT_DATABASE_URL", "").strip())


@contextmanager
def connection():
    try:
        import psycopg
        from psycopg.rows import dict_row

        with psycopg.connect(os.environ["ACCOUNT_DATABASE_URL"], connect_timeout=8,
                              row_factory=dict_row) as conn:
            yield conn
    except ExistingAccount:
        raise
    except Exception as exc:
        # Connection errors must never cause a second signup in a different database.
        raise AccountUnavailable() from exc


def initialize():
    if not enabled():
        return
    with connection() as conn:
        conn.execute("""CREATE SCHEMA IF NOT EXISTS notesgen_private""")
        conn.execute("""CREATE TABLE IF NOT EXISTS notesgen_private.accounts (
            id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL,
            name TEXT NOT NULL, password_hash TEXT NOT NULL
        )""")


def _cache_identity(user):
    # SQLite foreign keys require the same stable id when a service wakes on a new disk.
    with closing(db.get_db()) as conn, conn:
        conn.execute("""INSERT INTO users (id,email,name,password_hash)
            VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET
            name=excluded.name, password_hash=excluded.password_hash
            WHERE users.email=excluded.email""",
            (user["id"], user["email"], user["name"], user["password_hash"]))
    cached = db.get_user_by_id(user["id"])
    if not cached or cached["email"] != user["email"]:
        raise AccountUnavailable()
    return cached


def _insert(conn, user):
    saved = conn.execute("""INSERT INTO notesgen_private.accounts (id,email,name,password_hash)
        VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING RETURNING id""",
        (user["id"], user["email"], user["name"], user["password_hash"])).fetchone()
    if not saved:
        raise ExistingAccount()


def register(name, email, password):
    if db.get_user_by_email(email):
        raise ExistingAccount()
    password_hash = hash_password(password)
    if not enabled():
        try:
            return db.create_user(name=name, email=email, password_hash=password_hash)
        except db.DuplicateEmail as exc:
            raise ExistingAccount() from exc
    user = dict(id=str(uuid.uuid4()), email=email, name=name.strip(), password_hash=password_hash)
    with connection() as conn:
        _insert(conn, user)
    return _cache_identity(user)


def login(email, password):
    local = db.get_user_by_email(email)
    if not enabled():
        if not local or not verify_password(password, local["password_hash"]):
            return None
        if needs_password_rehash(local["password_hash"]):
            db.update_user_password_hash(local["id"], hash_password(password), local["password_hash"])
        return local

    with connection() as conn:
        remote = conn.execute("SELECT * FROM notesgen_private.accounts WHERE email=%s", (email,)).fetchone()
        user = remote or local
        if not user or not verify_password(password, user["password_hash"]):
            return None
        if local and local["id"] != user["id"]:
            raise AccountUnavailable()
        if needs_password_rehash(user["password_hash"]):
            user["password_hash"] = hash_password(password)
            if remote:
                conn.execute("UPDATE notesgen_private.accounts SET password_hash=%s WHERE id=%s",
                             (user["password_hash"], user["id"]))
        if not remote:
            _insert(conn, user)
    return _cache_identity(user)


def session_user(user_id):
    user = db.get_user_by_id(user_id)
    if user or not enabled():
        return user
    with connection() as conn:
        remote = conn.execute("SELECT * FROM notesgen_private.accounts WHERE id=%s", (user_id,)).fetchone()
    return _cache_identity(remote) if remote else None
