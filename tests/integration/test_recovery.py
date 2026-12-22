from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from core.security import recovery


def test_render_recovery_settings(isolated_env, monkeypatch):
    import server
    client = TestClient(server.app)
    monkeypatch.setenv("PUBLIC_APP_URL", " ")
    monkeypatch.setenv("RENDER_EXTERNAL_URL", "https://notesgen.onrender.com/")
    monkeypatch.setenv("RESEND_API_KEY", "test-secret")
    monkeypatch.setenv("RESET_EMAIL_FROM", "reset@example.org")
    assert recovery.app_url() == "https://notesgen.onrender.com"
    health = client.get("/api/health")
    assert health.json()["password_recovery_configured"] is True
    assert "test-secret" not in health.text and "reset@example.org" not in health.text
    monkeypatch.setenv("PUBLIC_APP_URL", "https://example.org/login")
    assert not recovery.configured()
    monkeypatch.setenv("PUBLIC_APP_URL", "https://example.org")
    assert recovery.app_url() == "https://example.org"
    monkeypatch.setenv("RESET_EMAIL_FROM", "  ")
    assert client.get("/api/health").json()["password_recovery_configured"] is False


@pytest.mark.parametrize("password", [
    "Abc1!", "abcdefghijk1!", "ABCDEFGHIJK1!", "Abcdefghijkl!", "Abcdefghijk1 ", "Ab1!" * 65
])
def test_register_rejects_weak_password(isolated_env, password):
    import server
    res = TestClient(server.app).post("/api/auth/register", json={
        "name": "Reader", "email": "a@example.org", "password": password,
    })
    assert res.status_code == 400


def test_recovery(isolated_env, monkeypatch):
    import server
    client = TestClient(server.app)
    post = lambda action, **data: client.post("/api/auth/" + action, json=data)
    email = "reader@example.org"
    old = "My!OldPassword1"
    new = "My!NewPassword2"
    account = post("register", name="Reader", email=email, password=old).json()
    headers = {"Authorization": "Bearer " + account["token"]}
    send = Mock(return_value=Mock(status_code=200))
    monkeypatch.setattr(recovery.requests, "post", send)
    monkeypatch.setenv("RESEND_API_KEY", "")
    assert post("forgot-password", email=email).status_code == 503
    monkeypatch.setenv("RESEND_API_KEY", "test")
    monkeypatch.setenv("RESET_EMAIL_FROM", "reset@example.org")
    monkeypatch.setenv("PUBLIC_APP_URL", "https://study.example.org")
    unknown = post("forgot-password", email="unknown@example.org")
    send.assert_not_called()
    known = post("forgot-password", email=email.upper())
    assert known.status_code == unknown.status_code == 200
    assert known.json() == unknown.json()
    post("forgot-password", email=email)
    send.assert_called_once()
    mail = send.call_args.kwargs["json"]
    assert mail["to"] == [email]
    token = mail["text"].split("https://study.example.org/reset-password#token=")[1].split()[0]
    assert token not in known.text
    assert post("reset-password", token=token, password="weak").status_code == 400
    assert post("reset-password", token=token, password=new).status_code == 200
    assert post("reset-password", token=token, password=old).status_code == 400
    assert client.get("/api/auth/me", headers=headers).status_code == 401
    assert post("login", email=email, password=old).status_code == 401
    login = post("login", email=email, password=new).json()
    assert login["user"]["id"] == account["user"]["id"]
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer " + login["token"]}).status_code == 200
    post("forgot-password", email=email)
    expired = send.call_args.kwargs["json"]["text"].split("#token=")[1].split()[0]
    with recovery.get_db() as db:
        db.execute("UPDATE password_resets SET expires_at=0")
    db.close()
    assert post("reset-password", token=expired, password=old).status_code == 400
