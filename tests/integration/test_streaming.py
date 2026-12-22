"""Streaming contracts with offline providers and isolated lecture data."""
import json
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from core.security.auth import create_access_token
from core.db import create_chat, create_user, get_chat, get_daily_usage_count
from core.ai.live_notes import get_draft, clear_draft, collect_chapter


@pytest.mark.parametrize("provider", ["gemini", "groq"])
def test_partial_chapter_is_readable_before_json_finishes(provider):
    def chunks():
        prefix = '{"concepts":[{"title":"HTTP","blocks":[{"content":"Request'
        yield SimpleNamespace(text=prefix, content=prefix)
        assert get_draft("job") == {"title": "Web", "text": "HTTP\n\nRequest"}
        assert get_draft("another") is None
        suffix = ' and response"}]}]}'
        yield SimpleNamespace(text=suffix, content=suffix)

    try:
        _, raw = collect_chapter(chunks(), "job", "Web", provider)
        assert json.loads(raw)["concepts"][0]["blocks"][0]["content"] == "Request and response"
    finally:
        clear_draft("job")
    assert get_draft("job") is None


@pytest.mark.parametrize("interrupt", [False, True])
def test_tutor_stream_saves_only_complete_answers(isolated_env, interrupt):
    import server
    user = create_user("Test", "stream@example.org", "unused")
    uid = user["id"]
    chat = create_chat(uid, "Graph {BFS}", "test", "english", "detailed",
                       "BFS uses a queue", "BFS visits nodes in order with a queue.")
    token = create_access_token(uid, user["email"], user["name"])

    class Tutor:
        def stream(self, messages):
            yield SimpleNamespace(content="A")
            if interrupt:
                raise RuntimeError("Provider disconnected")
            yield SimpleNamespace(content=[{"type": "text", "text": " queue"}])
            yield SimpleNamespace(content=".")

    with patch("core.rag.isolated_engine.get_text_llm", return_value=Tutor()):
        response = TestClient(server.app).post(
            f"/api/chats/{chat['id']}/chat", json={"question": "How does BFS work?"},
            headers={"Authorization": f"Bearer {token}", "Accept": "text/event-stream"},
        )
    assert response.status_code == 200
    events = [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]
    assert events[0]["type"] == "start"
    assert events[1] == {"type": "delta", "text": "A"}
    messages = get_chat(chat["id"], user_id=uid)["messages"]
    replies = [m["content"] for m in messages if m["role"] == "assistant"]
    if interrupt:
        assert events[-1]["type"] == "error"
        assert not replies and get_daily_usage_count(uid, "chat") == 0
    else:
        assert [e["text"] for e in events if e["type"] == "delta"] == ["A", " queue", "."]
        assert events[-1]["type"] == "done"
        assert replies == ["A queue."] and get_daily_usage_count(uid, "chat") == 1
