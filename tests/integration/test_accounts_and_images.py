"""Account and note illustration regression tests, without network calls."""
from contextlib import contextmanager
import sqlite3

from fastapi.testclient import TestClient

from core import db
from core.security import accounts
from core.security.auth import create_access_token
from core.config import reset_settings_cache


def test_saved_diagram_belongs_to_lecture_owner(isolated_env):
    import server
    client = TestClient(server.app)
    def identity(name):
        user = db.create_user(name, name + "@example.org", "unused")
        token = create_access_token(user["id"], user["email"], name)
        return user["id"], {"Authorization": "Bearer " + token}

    uid, headers = identity("reader")
    _, other_headers = identity("other")
    doc = {"chapters": [{"concepts": [{"id": "topic"}]}]}
    chat = db.create_chat(uid, "Queue", "test", "english", "detailed", "", "", structured_notes=doc)
    url = "/api/chats/" + chat["id"]
    image = dict(title="Queue", image="https://upload.wikimedia.org/wikipedia/commons/a/a1/Queue.svg",
                 source="https://commons.wikimedia.org/wiki/File:Queue.svg", author="Example", license="CC0")
    payload = {"concept_id": "topic", "diagram": image}
    assert client.put(url + "/diagram", headers=other_headers, json=payload).status_code == 404
    assert client.put(url + "/diagram", headers=headers, json={**payload, "concept_id": "wrong"}).status_code == 404
    assert client.put(url + "/diagram", headers=headers, json={
        **payload, "diagram": {**image, "image": "https://example.org/wrong.png"}
    }).status_code == 422
    assert client.put(url + "/diagram", headers=headers, json=payload).status_code == 200
    assert client.get(url, headers=headers).json()["diagrams"] == {"topic": image}
    assert client.put(url + "/diagram", headers=headers, json={**payload, "diagram": None}).status_code == 200
    assert client.get(url, headers=headers).json()["diagrams"] == {}


def test_account_restore_with_separate_store(isolated_env, monkeypatch):
    import server
    # Emulate PostgreSQL's parameter style using a separate test database.
    class Database:
        def __init__(self, conn):
            self.conn = conn

        def execute(self, sql, values=()):
            if sql.startswith("CREATE SCHEMA"):
                return
            return self.conn.execute(sql.replace("notesgen_private.", "").replace("%s", "?"), values)

    @contextmanager
    def connect():
        conn = sqlite3.connect(isolated_env / "account-store.db")
        conn.row_factory = lambda cursor, row: dict(zip([c[0] for c in cursor.description], row))
        try:
            with conn:
                yield Database(conn)
        finally:
            conn.close()

    monkeypatch.setenv("ACCOUNT_DATABASE_URL", "test-only")
    monkeypatch.setattr(accounts, "connection", connect)
    accounts.initialize()
    client = TestClient(server.app)
    credentials = {"email": "reader@example.com", "password": "Study!Pass1234"}
    response = client.post("/api/auth/register", json={**credentials, "name": "Reader"})
    assert response.status_code == 200
    account = response.json()
    headers = {"Authorization": "Bearer " + account["token"]}
    for index in range(2):
        monkeypatch.setenv("DATA_DIR", str(isolated_env / f"fresh-{index}"))
        reset_settings_cache()
        db.init_db()
        assert db.get_user_by_email(credentials["email"]) is None
        if index == 0:
            restored = client.get("/api/auth/me", headers=headers).json()
        else:
            assert client.post("/api/auth/register", json={**credentials, "name": "Duplicate"}).status_code == 409
            assert client.post("/api/auth/login", json={**credentials, "password": "bad"}).status_code == 401
            restored = client.post("/api/auth/login", json=credentials).json()["user"]
        assert restored["id"] == account["user"]["id"]
        assert "password_hash" not in restored
        assert db.get_user_by_email(credentials["email"])["id"] == restored["id"]


def test_auth_routes_and_builtin_diagram(isolated_env):
    import server
    if not server.frontend_dist.exists():
        import pytest
        pytest.skip("Requires built frontend")
    client = TestClient(server.app)
    for route in ["/login", "/signup", "/reset-password"]:
        assert 'id="root"' in client.get(route).text
    assert "Asynchronous" in client.get("/examples/queue-messaging.svg").text
