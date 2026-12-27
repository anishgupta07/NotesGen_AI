from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

from core.ai import notes_generator as generator
from core.ai.provider_router import extract_and_log_token_usage
from core.ai.note_schemas import BilingualPayload, FlowDiagram, LectureOutlineResponse, SourceMetadata
from core.media import youtube_helper


def test_youtube_runtime_checks_the_requested_video(isolated_env, monkeypatch):
    monkeypatch.setattr(youtube_helper, "get_settings", lambda: SimpleNamespace(youtube_data_api_key=""))
    page = SimpleNamespace(text=(
        '{"videoDetails":{"videoId":"unrelated","lengthSeconds":"3000"},'
        '"videoDetails":{"videoId":"abcdefghijk","lengthSeconds":"1994"}}'
    ))
    monkeypatch.setattr(youtube_helper.requests, "get", lambda *a, **k: page)
    assert youtube_helper.video_duration("abcdefghijk") == 1994
    assert youtube_helper.video_duration("another") is None


def test_runtime_and_bilingual_flow(isolated_env):
    outline = LectureOutlineResponse(title="Caching", subject="Design", chapters=[
        dict(id="c1", title="Cache", startTime=1938, endTime=2955, topicSummary="Cache lookup"),
        dict(id="c2", title="Invented", startTime=2955, endTime=3010, topicSummary="Unsupported"),
    ])
    payload = BilingualPayload(concepts=[dict(
        id="hit", title="Cache hit", hinglishExplanation="Data cache mein mil gaya.",
        blocks=[dict(type="paragraph", content="Wait\u2014let me make sure the diagram block holds the flow object properly."),
                dict(type="paragraph", content="The cache has the requested value.", startTime=2955)],
        sourceReferences=[dict(startTime=2955, endTime=3000)]
    )], practiceQuestions=[dict(id="q", question="Found?", correctAnswer="Yes",
                               explanation="Cache hit", timestamp=2955)])
    flow = FlowDiagram(nodes=[dict(id="r", label="Request", targets=["c"]),
                              dict(id="c", label="Cache")], steps=["Look up the key."])
    with patch.object(generator, "_invoke_structured_json", side_effect=[outline, payload, flow]) as calls:
        doc = generator.generate_structured_lecture(
            "[32:18 - 33:14] Cache hit", language="bilingual", source_meta=SourceMetadata(durationSeconds=1994))
    assert len(doc.chapters) == 1 and doc.chapters[0].endTime == 1994
    concept = doc.chapters[0].concepts[0]
    assert concept.sourceReferences[0].endTime == 1994
    assert doc.practiceBank[0].timestamp == 1938
    assert concept.blocks[0].title == "Hinglish intuition"
    assert concept.blocks[1].startTime is None and concept.blocks[2].flow == flow
    assert "let me make sure" not in doc.model_dump_json()
    assert calls.call_count == 3


def test_owner_usage(isolated_env, monkeypatch):
    import server
    from core.db import create_user
    from core.security.auth import create_access_token
    client = TestClient(server.app)
    owner = create_user("Owner", "owner@example.org", "unused")
    token = create_access_token(owner["id"], owner["email"], owner["name"])
    headers = {"Authorization": "Bearer " + token}
    monkeypatch.setenv("NOTES_OWNER_USER_ID", "another-id")
    assert client.get("/api/owner/usage").status_code == 401
    assert client.get("/api/owner/usage", headers=headers).status_code == 403
    monkeypatch.setenv("NOTES_OWNER_USER_ID", owner["id"])
    monkeypatch.setenv("GROQ_MONTHLY_TOKEN_BUDGET", "100")
    monkeypatch.delenv("GEMINI_MONTHLY_TOKEN_BUDGET", raising=False)
    for _ in range(2):
        extract_and_log_token_usage(SimpleNamespace(usage_metadata={"input_tokens": 20, "output_tokens": 10}),
                                    "llama", "Chapter 1/3")
    response = SimpleNamespace(usage_metadata=SimpleNamespace(total_token_count=25))
    extract_and_log_token_usage(response, "gemini-flash", "Video")
    report = client.get("/api/owner/usage", headers=headers).json()
    assert report["total"] == 85
    assert report["gemini_video"]["used_seconds"] == 0  # Token reports alone do not count video.
    gemini, groq = report["providers"]
    assert gemini["remaining"] is None
    assert groq["remaining"] == 40 and groq["breakdown"][0]["calls"] == 2


def test_groq_first_and_gemini_fallback(isolated_env, monkeypatch):
    monkeypatch.setenv("NOTES_TEXT_PROVIDER", "groq")
    result = '{"title":"Caching","subject":"Design","chapters":[]}'
    llm = Mock()
    llm.invoke.return_value = SimpleNamespace(content=result)
    with patch.object(generator, "get_text_llm", return_value=llm), \
         patch.object(generator, "get_gemini_client") as gemini:
        assert generator._invoke_structured_json("s", "u", LectureOutlineResponse, "outline").title == "Caching"
        gemini.assert_not_called()
        llm.invoke.side_effect = ValueError("unavailable")
        gemini.return_value.models.generate_content.return_value = SimpleNamespace(text=result)
        assert generator._invoke_structured_json("s", "u", LectureOutlineResponse, "outline").title == "Caching"
        gemini.assert_called_once()

def test_bilingual_structured_content_needs_no_repair():
    payload = BilingualPayload(concepts=[
        dict(id=str(i), title="Caching", hinglishExplanation="Data cache mein hai.", **fields)
        for i, fields in enumerate([
            dict(summary="The cache stores data."),
            dict(blocks=[dict(type="step_list", items=["Read the key", "Check the cache"])]),
            dict(blocks=[dict(type="table", rows=[["Hit", "Return the value"]])]),
            dict(englishExplanation="The value is cached."),
        ])
    ])
    with patch.object(generator, "_invoke_structured_json") as model:
        generator._prepare_bilingual(payload, None)
        model.assert_not_called()
    assert all(c.blocks[0].title == "Hinglish intuition" for c in payload.concepts)
    assert payload.concepts[-1].blocks[1].content == "The value is cached."


def test_bilingual_repairs_only_missing_explanations():
    payload = BilingualPayload(concepts=[
        dict(id="hit", title="Hit", hinglishExplanation="Data mila.", blocks=[dict(type="code", content="get(k)")]),
        dict(id="other", title="Key", hinglishExplanation="Key unique hai.", summary="A key is unique."),
        dict(id="miss", title="Miss", hinglishExplanation="Data nahi mila."),
    ])
    repair = SimpleNamespace(explanations=["Found the value.", "Value missing."])
    with patch.object(generator, "_invoke_structured_json", return_value=repair) as model:
        generator._prepare_bilingual(payload, "job")
        model.assert_called_once()
        assert "Key unique" not in model.call_args.kwargs["user_prompt"]
    assert payload.concepts[0].blocks[1].content == "Found the value."
    assert payload.concepts[0].blocks[2].type == "code"
    assert payload.concepts[2].blocks[1].content == "Value missing."


def test_bilingual_translation_failure_preserves_chapter(isolated_env):
    outline = LectureOutlineResponse(title="Caching", subject="Design", chapters=[
        dict(id="ch", title="Cache", startTime=0, endTime=10, topicSummary="Lookup")
    ])
    payload = BilingualPayload(concepts=[dict(id="key", title="Lookup", hinglishExplanation="Data mila.")])
    with patch.object(generator, "_invoke_structured_json", side_effect=[outline, payload, RuntimeError("quota")]):
        doc = generator.generate_structured_lecture("[00:00 - 00:10] Lookup", language="bilingual")
    blocks = doc.chapters[0].concepts[0].blocks
    assert blocks[0].content == "Data mila."
    assert blocks[1].type == "warning"
