"""Offline regression tests for lecture quality and bounded repair."""

import json
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from core.ai import notes_generator as notes
from core.ai.live_notes import RepetitiveOutput, collect_chapter, get_draft
from core.ai.prompts import detect_subject_template
from core.ai.quality import QualityRepair, apply_repairs, inspect_chapter, mermaid_source
from core.ai.note_schemas import ChapterGenerationPayload, LectureOutlineResponse


def outline():
    return LectureOutlineResponse(title="Low-level design", subject="LLD", detectedTemplate="lld", chapters=[
        dict(id="c", title="Payments", startTime=0, endTime=60, topicSummary="Payment types")
    ])


def payload(*blocks):
    return ChapterGenerationPayload(concepts=[dict(id="p", title="Payment types", blocks=blocks)])


@pytest.mark.parametrize("provider", ["groq", "gemini"])
def test_stream_loop_stops_early_and_clears_preview(provider):
    phrase = "forevermore universally absolutely positively without reservation anywhere anytime anyhow anywhere anyhow anyways whatsoever "
    text = json.dumps({"concepts": [{"title": "Benefits", "blocks": [{"content": phrase * 196}]}]})
    consumed = []

    def chunks():
        for i in range(0, len(text), 17):
            consumed.append(i)
            yield SimpleNamespace(content=text[i:i+17], text=text[i:i+17])

    stream = chunks()
    with pytest.raises(RepetitiveOutput):
        collect_chapter(stream, "bad", "LLD", provider)
    assert max(consumed) < len(text) // 10
    assert get_draft("bad") is None
    assert next(stream, None) is None


def test_stream_retries_only_current_chapter_once():
    problem = RepetitiveOutput("loop")
    with patch.object(notes, "_invoke_structured_json", side_effect=[outline(), problem, problem]) as invoke:
        with pytest.raises(RepetitiveOutput):
            notes.generate_structured_lecture("[00:00] A payment interface.")
    assert invoke.call_count == 3
    assert invoke.call_args_list[1].kwargs["temperature"] == 0.15
    assert invoke.call_args_list[2].kwargs["temperature"] == 0.45
    assert "previous stream" in invoke.call_args.kwargs["system_prompt"]


def test_repair_batch_preserves_valid_work_and_ignores_extra_ids():
    draft = payload(
        dict(type="code", content="print(0)\n" * 80),
        dict(type="paragraph", content="A payment method " * 65),
        dict(type="diagram", content="not a diagram"),
        dict(type="bullet_list", items=["UPI is a payment method.", "UPI is a payment method."]),
    )
    repair = QualityRepair(replacements=[
        dict(id="0.1", points=["The interface defines a payment operation."]),
        dict(id="0.2", diagram="classDiagram\nPayment <|.. UPI", points=["UPI implements Payment."]),
        dict(id="0.9", points=["Unrelated"]),
    ])
    with patch.object(notes, "_invoke_structured_json", side_effect=[outline(), draft, repair]) as invoke:
        doc = notes.generate_structured_lecture("[00:00] UPI implements the Payment interface.")
    request = json.loads(invoke.call_args.kwargs["user_prompt"])
    assert set(request["flagged"]) == {"0.1", "0.2"}
    assert invoke.call_count == 3
    blocks = doc.chapters[0].concepts[0].blocks
    assert blocks[0].content == "print(0)\n" * 80
    assert blocks[1].type == "bullet_list" and blocks[1].sourceType == "ai_explanation"
    assert blocks[2].content == "classDiagram\nPayment <|.. UPI"
    assert blocks[3].items == ["UPI is a payment method."]
    assert "Unrelated" not in doc.model_dump_json()


def test_failed_repair_keeps_supported_material_only():
    draft = payload(
        dict(type="paragraph", content="The interface is useful. The interface is useful."),
        dict(type="paragraph", content="A definition " + " ".join(str(i) for i in range(190))),
        dict(type="bullet_list", items=["Define a contract.", "This is 99% faster."]),
        dict(type="paragraph", sourceType="transcript_quote", content="Made up quote."),
    )
    with patch.object(notes, "_invoke_structured_json", side_effect=[outline(), draft, RuntimeError("quota")]):
        doc = notes.generate_structured_lecture("[00:00] Define a contract.")
    blocks = doc.chapters[0].concepts[0].blocks
    assert len(blocks) == 2
    assert blocks[0].content == "The interface is useful."
    assert blocks[1].items == ["Define a contract."]


def test_repair_cannot_reintroduce_repetition():
    draft = payload(dict(type="definition", content="word " * 100))
    issues = inspect_chapter(draft, "Interfaces")
    with pytest.raises(ValueError, match="No reliable"):
        apply_repairs(draft, issues, QualityRepair(replacements=[
            dict(id="0.0", points=["loop " * 16])
        ]), "Interfaces")


@pytest.mark.parametrize("source", [
    "flowchart TD\nA((Start)) --> B{Ready}\nB -.-> C[(Store)]",
    "graph LR\nA ---|5| B", "classDiagram\nPayment <|.. UPI",
    "stateDiagram-v2\n[*] --> Paid", "sequenceDiagram\nA->>B: Pay",
    "erDiagram\nUSER ||--o{ NOTE : writes", "xychart-beta\nline [1,2,3]", "mindmap\n  root((LLD))",
])
def test_rich_diagrams_survive_normalization(source):
    draft = payload(dict(type="diagram", content=source))
    assert not inspect_chapter(draft, "lecture")
    notes._prepare_visuals(draft, "english")
    assert draft.concepts[0].blocks[0].content == source


def test_unsafe_or_empty_diagram_rejected():
    for source in ["flowchart TD", "graph LR\nclick A callback", "classDiagram\n<script>", "graph TD\n%%{init: {}}%%"]:
        assert not mermaid_source(source)
    assert detect_subject_template("Low-level design") == "lld"
    assert detect_subject_template("Neural networks") == "machine_learning"


def test_missing_uml_and_bad_measurement_share_one_repair():
    draft = payload(dict(type="definition", content="UPI implements Payment."),
                    dict(type="paragraph", content="A transaction takes 5 ms."))
    draft.concepts[0].title = "Payment class diagram"
    response = QualityRepair(replacements=[
        dict(id="0.1", points=["The recorded time is 15 ms."]),
        dict(id="0.2", diagram="classDiagram\nPayment <|.. UPI"),
    ])
    with patch.object(notes, "_invoke_structured_json", side_effect=[outline(), draft, response]) as invoke:
        doc = notes.generate_structured_lecture("[00:00] UPI implements Payment. A transaction takes 15 ms.")
    assert invoke.call_count == 3
    blocks = doc.chapters[0].concepts[0].blocks
    assert blocks[1].items == ["The recorded time is 15 ms."]
    assert blocks[2].diagramType == "mermaid"


def test_clean_multi_sentence_explanation_stays_prose_in_detailed_mode():
    draft = payload(dict(type="paragraph", content=(
        "An interface gives each payment method a common operation. "
        "The checkout calls that operation when a customer pays. "
        "Each provider handles the details of its own transaction."
    )))
    assert not inspect_chapter(draft, "Payment interface")
    block = draft.concepts[0].blocks[0]
    assert block.type == "paragraph" and "common operation" in block.content


def test_list_prefixes_are_stripped_and_negative_numbers_kept():
    draft = payload(dict(type="step_list", items=[
        "1. Client sends the score request to the load balancer.",
        "1. Step 1: Ingestion splits the file.",
        "2) Cache miss triggers a database lookup.",
        "-1 is returned when the key does not exist.",
        "• Cache stores the result with a TTL.",
    ]))
    assert not inspect_chapter(draft, "score load balancer cache database TTL ingestion")
    assert draft.concepts[0].blocks[0].items == [
        "Client sends the score request to the load balancer.",
        "Ingestion splits the file.",
        "Cache miss triggers a database lookup.",
        "-1 is returned when the key does not exist.",
        "Cache stores the result with a TTL.",
    ]


def test_architecture_beta_and_flow_role_metadata_supported():
    from core.ai.note_schemas import FlowDiagram

    arch = "architecture-beta\nservice api(server)[API]\nservice db(database)[DB]\napi:R -- L:db"
    assert mermaid_source(arch) == arch
    assert not mermaid_source("flowchart TD\nclassDef bad fill:#000\nA --> B")
    assert not mermaid_source("architecture-beta\nclick api bad\nservice api(server)[API]")

    flow = FlowDiagram(
        nodes=[
            {"id": "c", "label": "Riya's Phone", "role": "mobile", "group": "Client", "badge": "2 MB", "edgeLabels": [{"target": "s", "label": "POST /upload"}], "targets": ["s"]},
            {"id": "s", "label": "Upload Server", "role": "server", "group": "Backend", "badge": "5x400KB", "targets": ["b"]},
            {"id": "b", "label": "S3 Bucket", "role": "object_storage", "group": "Storage", "badge": "S3", "targets": []},
        ],
        steps=["**Upload:** Phone posts the photo."],
    )
    assert len(flow.layers()) == 3
    assert flow.nodes[0].role == "mobile"
    assert flow.nodes[0].edgeLabels[0].target == "s"
    assert flow.nodes[0].edgeLabels[0].label == "POST /upload"


def test_inline_tokenizer_and_pdf_markup_exact_cases():
    from core.ai.quality import strip_inline_markup
    from core.media.pdf_exporter import _safe_para_text

    legacy = "If `` `Samosa` `` and `` `Patties` `` were queried recently, `` `Chai` `` is removed."
    assert strip_inline_markup(legacy) == "If Samosa and Patties were queried recently, Chai is removed."
    pdf_legacy = _safe_para_text(legacy, dark=True)
    assert "`" not in pdf_legacy
    assert "Samosa</font> and <font" in pdf_legacy and "Patties</font> were queried recently," in pdf_legacy

    nested = "4. **State Corruption:** The cache processes `Singer` first, and then overwrites it with `Dancer`. ==The cache now holds `Dancer` while the database correctly holds `Singer`.=="
    pdf_nested = _safe_para_text(nested, dark=False)
    assert "<b>State Corruption:</b>" in pdf_nested
    assert "<font backColor=" in pdf_nested and "==" not in pdf_nested and "`" not in pdf_nested

    assert strip_inline_markup("x == y and 2 * 3") == "x == y and 2 * 3"
    assert _safe_para_text("x == y and 2 * 3") == "x == y and 2 * 3"


def test_thinking_config_matches_gemini_generation():
    from core.ai.provider_router import build_thinking_config
    from google.genai import types

    cfg_25 = build_thinking_config("gemini-2.5-flash", light=False)
    assert cfg_25.thinking_budget == 2048 and cfg_25.thinking_level is None
    cfg_25_light = build_thinking_config("gemini-2.5-flash", light=True)
    assert cfg_25_light.thinking_budget == 0 and cfg_25_light.thinking_level is None
    cfg_4 = build_thinking_config("gemini-4-hydrogen", light=False)
    assert cfg_4.thinking_level == types.ThinkingLevel.MEDIUM and cfg_4.thinking_budget is None
    cfg_4_light = build_thinking_config("gemini-4-hydrogen", light=True)
    assert cfg_4_light.thinking_level == types.ThinkingLevel.LOW and cfg_4_light.thinking_budget is None
