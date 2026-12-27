"""Exercise real LangGraph routing while keeping media and LLM calls offline."""

from unittest.mock import patch

import pytest

from core.ai.gemini_video import GeminiVideoUnavailableError
from core.ai.note_schemas import ChapterGenerationPayload, LectureOutlineResponse
from core.graphs.lecture import lecture_graph
from core.graphs.sources import LectureRun
from core.graphs.tutor import TutorRun, tutor_graph


def youtube():
    return LectureRun({
        "source_type": "youtube", "source_input": "https://youtu.be/8hly31xKli0",
        "normalized_video_id": "8hly31xKli0", "language": "english", "note_style": "detailed",
    })


def steps(run):
    for event in lecture_graph.stream({"source_type": run.job["source_type"]},
                                      context=run, stream_mode="updates"):
        yield from event


def test_captions_only_for_unknown_runtime(isolated_env):
    run = youtube()
    with patch("core.graphs.sources.fetch_video_oembed_metadata", return_value={}), \
         patch("core.graphs.sources.get_youtube_transcript_with_timestamps", return_value=None), \
         patch("core.graphs.sources.analyze_youtube_video_with_gemini") as video:
        events = []
        with pytest.raises(ValueError, match="Cannot verify YouTube runtime"):
            events.extend(steps(run))
        assert events == ["metadata", "lookup", "captions"]
        video.assert_not_called()


def test_cancel_between_attempts_stops_fallback(isolated_env):
    run = youtube()
    def cancel(*args, **kwargs):
        run.cancelled = lambda: True
        raise GeminiVideoUnavailableError("timeout")

    with patch("core.graphs.sources.fetch_video_oembed_metadata", return_value={"duration_seconds": 600}), \
         patch("core.graphs.sources.analyze_youtube_video_with_gemini", side_effect=cancel), \
         patch("core.graphs.sources.get_youtube_transcript_with_timestamps") as captions:
        assert list(steps(run)) == ["metadata", "lookup", "video"]
        captions.assert_not_called()


def test_rejected_upload_skips_generation_and_preserves_cli_file(isolated_env):
    source = isolated_env / "sample.mp3"
    source.write_bytes(b"input")
    run = LectureRun({"source_type": "upload", "source_input": str(source), "language": "english"})
    with patch("core.graphs.sources.process_uploaded_media", return_value=[]), \
         patch("core.graphs.sources.transcribe_all", return_value="unrelated"), \
         patch("core.graphs.sources.check_video_educational", return_value=(False, "Rejected")), \
         patch("core.graphs.lecture.generate_structured_lecture") as generate:
        with pytest.raises(ValueError, match="Rejected"):
            list(steps(run))
        generate.assert_not_called()
    assert source.read_bytes() == b"input"


def test_cli_uses_same_graph_without_writing_web_records(isolated_env):
    from main import run_pipeline
    outline = LectureOutlineResponse(title="Caching", subject="Design", chapters=[
        dict(id="ch1", title="Lookup", startTime=0, endTime=30, topicSummary="Lookup")
    ])
    payload = ChapterGenerationPayload(concepts=[dict(
        id="lookup", title="Lookup", blocks=[dict(type="paragraph", content="Read from memory.")]
    )])
    with patch("core.graphs.sources.fetch_video_oembed_metadata", return_value={}), \
         patch("core.graphs.sources.get_youtube_transcript_with_timestamps", return_value="[00:00] Lookup"), \
         patch("core.graphs.sources.check_video_educational", return_value=(True, "OK")), \
         patch("core.ai.notes_generator._invoke_structured_json", side_effect=[outline, payload]), \
         patch("core.jobs.manager._save_completed_lecture") as publish, \
         patch("core.graphs.sources.set_cached_payload") as cache:
        result = run_pipeline("https://youtu.be/8hly31xKli0")
        assert result["title"] == "Caching"
        assert result["structured_notes"]["chapters"][0]["endTime"] == 1
        publish.assert_not_called()
        cache.assert_not_called()


@pytest.mark.parametrize("question, expected", [
    ("   ", ["screen"]),
    ("What is a cache?", ["screen", "retrieve"]),
])
def test_tutor_stops_before_model_without_support(isolated_env, question, expected):
    run = TutorRun("lecture", question, "Caching", "english", [], "student", True, None)
    with patch("core.rag.isolated_engine._load_documents", return_value=[]) as load, \
         patch("core.rag.isolated_engine.get_text_llm") as model:
        updates = tutor_graph.stream({}, context=run, stream_mode="updates")
        assert [name for event in updates for name in event] == expected
        assert load.call_count == int("retrieve" in expected)
        assert isinstance(run.answer, str) and run.answer
        model.assert_not_called()


def test_long_lecture_advances_once_per_chapter(isolated_env):
    from core.ai import notes_generator

    count = 40
    outline = LectureOutlineResponse(title="Networks", subject="Design", chapters=[
        dict(id=f"ch{i}", title=f"Topic {i}", startTime=i, endTime=i + 1, topicSummary="Network")
        for i in range(count)
    ])
    payloads = [ChapterGenerationPayload(concepts=[dict(
        id=f"c{i}", title=f"Concept {i}", blocks=[dict(type="paragraph", content=f"Detail {i}")]
    )]) for i in range(count)]
    progress = []
    with patch("core.graphs.chapters.time.sleep"), \
         patch.object(notes_generator, "_invoke_structured_json", side_effect=[outline, *payloads]) as model:
        doc = notes_generator.generate_structured_lecture(
            "Networking lecture", on_chapter_ready=lambda chapter, done, total: progress.append(done)
        )
    assert progress == list(range(1, count + 1))
    assert len(doc.chapters) == count
    assert model.call_count == count + 1
