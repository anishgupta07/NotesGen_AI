import pytest
from fastapi.testclient import TestClient

from core import db
from core.security.auth import create_access_token
from core.media.pdf_exporter import generate_lecture_pdf_bytes
from core.ai.note_schemas import FlowDiagram


def workers():
    ids = list("abcd")
    return FlowDiagram(nodes=[
        dict(id="start", label="Incoming requests", targets=ids),
        *[dict(id=i, label="Worker " + i, detail="Own memory", targets=["db"]) for i in ids],
        dict(id="db", label="Shared PostgreSQL / Redis"),
    ], steps=["A worker receives each request.", "All workers access shared storage."])


def test_flow_validation():
    flow = workers()
    assert [len(row) for row in flow.layers()] == [1, 4, 1]
    for target in ["unknown", "start", "db"]:
        flow.nodes[-1].targets = [target]
        with pytest.raises(ValueError):
            flow.layers()


def test_flow_save_and_export(isolated_env, monkeypatch):
    import server
    from core.ai import notes_generator
    client = TestClient(server.app)

    def identity(name):
        user = db.create_user(name, name + "@example.org", "unused")
        token = create_access_token(user["id"], user["email"], name)
        return user["id"], {"Authorization": "Bearer " + token}

    uid, headers = identity("reader")
    _, stranger = identity("other")
    doc = {"title": "Workers", "chapters": [{"id": "ch", "title": "Architecture",
           "concepts": [{"id": "topic", "title": "Memory", "blocks": [{"type": "paragraph", "content": "Intro"}]}]}]}
    chat = db.create_chat(uid, "Workers", "test", "english", "detailed", "", "", structured_notes=doc)
    url = "/api/chats/" + chat["id"] + "/flow"
    data = {"concept_id": "topic"}
    monkeypatch.setattr(notes_generator, "_invoke_structured_json", lambda **kw: workers())
    assert client.post(url, headers=stranger, json=data).status_code == 404
    assert client.post(url, headers=headers, json=data).status_code == 200
    assert client.post(url, headers=headers, json=data).status_code == 409
    data["index"] = 1
    assert client.post(url, headers=headers, json=data).status_code == 200
    broken = workers()
    broken.nodes[0].targets = ["missing"]
    monkeypatch.setattr(notes_generator, "_invoke_structured_json", lambda **kw: broken)
    assert client.post(url, headers=headers, json=data).status_code == 502
    saved = db.get_chat(chat["id"], user_id=uid)
    blocks = saved["structured_notes"]["chapters"][0]["concepts"][0]["blocks"]
    assert len(blocks) == 2 and blocks[0]["content"] == "Intro"
    assert blocks[1]["flow"] == workers().model_dump()
    for theme in ["dark", "light"]:
        assert generate_lecture_pdf_bytes(saved, theme=theme).startswith(b"%PDF")
