from types import SimpleNamespace
from unittest.mock import patch

from core.ai import notes_generator as generator
from core.ai.note_schemas import LectureOutlineResponse, SourceMetadata
from core.media import transcriber


def test_transcribe_all_uses_verbose_json_segments_and_real_offsets(monkeypatch, tmp_path):
    c1 = tmp_path / "part_000.mp3"
    c2 = tmp_path / "part_001.mp3"
    c1.write_bytes(b"a")
    c2.write_bytes(b"b")
    monkeypatch.setattr(transcriber, "get_settings", lambda: SimpleNamespace(groq_api_key="test"))

    responses = [
        SimpleNamespace(
            duration=42.5,
            segments=[
                {"start": 0.0, "end": 12.0, "text": "Intro to stacks."},
                {"start": 12.0, "end": 30.0, "text": "Push and pop run in O(1)."},
                {"start": 30.0, "end": 42.5, "text": "LIFO order example."},
            ],
        ),
        SimpleNamespace(
            duration=18.0,
            segments=[{"start": 0.0, "end": 18.0, "text": "Next topic: queues."}],
        ),
    ]
    with patch.object(transcriber, "_call_whisper", side_effect=responses):
        out = transcriber.transcribe_all([str(c1), str(c2)], auto_cleanup=False)

    assert "[00:00 - 00:30] Intro to stacks. Push and pop run in O(1)." in out
    assert "[00:30 - 00:42] LIFO order example." in out
    assert "[00:42 - 01:00] Next topic: queues." in out


def test_outline_retries_and_falls_back_to_single_chapter_on_empty_response():
    empty_outline = LectureOutlineResponse(title="Audio Lecture", subject="CS", chapters=[])
    window = "[00:00 - 04:30] Today we learn binary search trees and why lookup takes O(log n) average time."
    source = SourceMetadata(type="upload", title="BST Audio", ingestionMethod="groq_whisper")

    with patch.object(generator, "_invoke_structured_json", side_effect=[empty_outline, empty_outline]) as mock_llm:
        outline, sources, completed = generator._build_or_restore_outline(
            windows=[window],
            evidence_text=window,
            source=source,
            outline_prompt="test prompt",
            checkpoint={},
            save_plan=None,
            job_id=None,
            is_cancelled=None,
        )

    assert mock_llm.call_count == 2
    assert len(outline.chapters) == 1
    assert outline.chapters[0].startTime == 0
    assert outline.chapters[0].endTime == 270
    assert sources == [0]
    assert completed == []
