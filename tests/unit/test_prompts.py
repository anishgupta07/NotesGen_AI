"""Contracts between prompt templates and their Python callers."""

from typing import get_args

import pytest

from core.ai.prompts import build_chapter_notes_prompt, catalog, render_prompt
from core.ai.note_schemas import SubjectTemplate


def test_catalog_is_independent_of_working_directory(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    catalog.cache_clear()
    assert set(catalog()) >= {
        "chapter", "diagrams", "guardrail", "languages", "outline",
        "structured", "subjects", "tutor", "video",
    }
    assert set(catalog()["subjects"]) == set(get_args(SubjectTemplate))


@pytest.mark.parametrize("mode", ["english", "hinglish", "bilingual"])
@pytest.mark.parametrize("style, rule", [("cheatsheet", "quick"), ("detailed", "detailed")])
def test_chapter_assembles_language_style_and_subject(mode, style, rule):
    for subject in get_args(SubjectTemplate):
        prompt = build_chapter_notes_prompt("Example", 12, 34, mode, subject, style)
        if rule == "quick":
            assert render_prompt("languages", mode) in prompt
            assert "essential concepts" in prompt and "sequenceDiagram" not in prompt
            assert "Example" in prompt and "12s" in prompt and "34s" in prompt
            continue
        assert "Communication diagram" in prompt and "Internal working diagram" in prompt
        for group, key in [
            ("languages", mode), ("subjects", subject), ("chapter", rule), ("diagrams", "rules")
        ]:
            assert render_prompt(group, key) in prompt
        assert "Example" in prompt and "12s" in prompt and "34s" in prompt


def test_prompt_fields_are_literal_and_required():
    raw = '{"cost": "$5", "example": "${error} {context} $$x$$"}'
    assert raw in render_prompt("structured", "invalid", error="bad value", raw=raw)
    with pytest.raises(KeyError, match="raw"):
        render_prompt("structured", "invalid", error="bad value")
