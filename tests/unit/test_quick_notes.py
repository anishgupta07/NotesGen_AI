from core.ai.notes_generator import _covered_topics, _slice_evidence_for_chapter, _trim_repeated_prose
from core.ai.note_schemas import Chapter, Concept
from core.jobs.cache import build_cache_key


def test_shared_boundary_caption_is_sent_once():
    text = "[00:45] first\n[01:00] second\n[01:15] more"
    left = _slice_evidence_for_chapter(text, 0, 60, shared_end=True)
    right = _slice_evidence_for_chapter(text, 60, 120)
    assert left + right == text
    assert "second" not in left and "first" not in right


def test_ranged_evidence_preserves_spanning_segments_and_sparse_fallback():
    text = "[00:00 - 00:50] intro\n[00:50 - 01:10] transition\n[01:10 - 01:30] new"
    left = _slice_evidence_for_chapter(text, 0, 60, shared_end=True)
    right = _slice_evidence_for_chapter(text, 60, 90)
    assert "transition" in left and "transition" in right
    assert "intro" not in right and "new" not in left
    assert "new" in _slice_evidence_for_chapter(text, 95, 100)


def test_prune_only_repeated_explanations():
    concept = Concept(id="a", title="Queue", summary="FIFO order.", blocks=[
        {"type": "definition", "content": "FIFO order"},
        {"type": "paragraph", "content": "FIFO  order."},
        {"type": "example", "content": "FIFO order"},
        {"type": "paragraph", "content": "FIFO order", "sourceType": "ai_explanation"},
        {"type": "code", "content": "FIFO order"},
        {"type": "paragraph", "content": "FIFO order", "startTime": 40},
    ])
    _trim_repeated_prose(concept)
    assert concept.summary is None
    assert [b.type for b in concept.blocks] == ["definition", "example", "paragraph", "code", "paragraph"]


def test_context_includes_only_recent_titles():
    concepts = [Concept(id=str(i), title=f"Topic {i}", summary="Long explanation") for i in range(10)]
    context = _covered_topics([Chapter(id="ch", title="Lecture", concepts=concepts)])
    assert "Long explanation" not in context and "Topic 3" not in context
    assert "Topic 4" in context and "Topic 9" in context
    assert _covered_topics([]) == ""


def test_unverified_timeline_caches_are_refreshed(isolated_env):
    for layer in ("metadata", "evidence", "notes"):
        same = build_cache_key(layer, "abc") == build_cache_key(layer, "abc", source_version="v2")
        assert not same


def test_quick_points_preserve_both_languages_without_diagram_repair():
    from core.ai.quality import compact_points, inspect_chapter
    from core.ai.note_schemas import ChapterGenerationPayload

    payload = ChapterGenerationPayload(objectives=["extra"], concepts=[Concept(
        id="a", title="Binary tree", blocks=[
            {"type": "intuition", "title": "Hinglish intuition", "content": "Har node ke do ya kam children hote hain."},
            {"type": "paragraph", "title": "English explanation", "content": "Each node has at most two children."},
            {"type": "bullet_list", "items": ["Left child", "Right child", "extra"]},
            {"type": "diagram", "content": "flowchart TD\n A --> B"},
        ])])
    compact_points(payload)
    assert not inspect_chapter(payload, "", quick=True)
    compact_points(payload)
    assert not payload.objectives
    blocks = payload.concepts[0].blocks
    assert [b.type for b in blocks] == ["intuition", "paragraph", "bullet_list"]
    assert blocks[-1].items == ["Left child", "Right child"]
