"""Check draft blocks locally before spending tokens on a single repair batch."""

import re
from difflib import SequenceMatcher

from pydantic import BaseModel, Field

from core.ai.live_notes import clean_prose, is_looping
from core.ai.schemas import ChapterGenerationPayload, ContentBlock


class Replacement(BaseModel):
    id: str
    points: list[str] = Field(default_factory=list)
    diagram: str | None = None


class QualityRepair(BaseModel):
    replacements: list[Replacement]


_HEADER = re.compile(
    r"^(?:(?:flowchart|graph)\s+(?:TD|TB|BT|LR|RL)|sequenceDiagram|classDiagram|"
    r"stateDiagram(?:-v2)?|erDiagram|mindmap|xychart(?:-beta)?)\b"
)
_UNSAFE = re.compile(r"%%|(?:^|\n)\s*(?:click|link|style|classDef|linkStyle)\s|https?://|<[/!]?[a-zA-Z][^>]*>", re.I)
_PROSE = {"paragraph", "intuition", "definition", "example", "analogy", "observation",
          "key_takeaway", "warning", "solution", "question"}
_PROMISE = re.compile(r"\b(?:guarantee[sd]? (?:maximum|perfect|zero|100%)|without exceptions? whatsoever|"
                      r"always guarantees?|guaranteed (?:success|performance|scalability))\b", re.I)


def mermaid_source(text: str | None) -> str:
    """Accept bounded diagram source only. The browser handles full syntax and SVG validation."""
    source = re.sub(r"^```(?:mermaid)?\s*|\s*```$", "", (text or "").strip()).replace("\\n", "\n")
    header = _HEADER.match(source)
    if not header or len(source) > 6000 or _UNSAFE.search(source):
        return ""
    if not source[header.end():].strip(" ;\n\t"):
        return ""
    return source


def _key(value):
    return " ".join(value.split()).rstrip(".")


def _unique(lines):
    return list(dict.fromkeys(text for line in lines if (text := clean_prose(line))))


def _issue(text, evidence):
    if is_looping(text) or _PROMISE.search(text):
        return "repetition or unsupported guarantee"
    if len(text.split()) > 50:
        return "too long"
    for number in re.findall(r"\b\d+(?:\.\d+)?\s*(?:%|ms\b|GB\b|MB\b|million\b|billion\b)", text, flags=re.I):
        value = re.escape("".join(number.lower().split()))
        if not re.search(r"(?<![\d.])" + value, evidence):
            return "unverified measurement"
    return None


def inspect_chapter(payload: ChapterGenerationPayload, evidence: str) -> dict:
    """Keep usable blocks in place. Return only the locations needing model help."""
    issues = {}
    compact = "".join(evidence.lower().split())
    for field in ("objectives", "prerequisites", "takeaways"):
        values = _unique(getattr(payload, field))
        setattr(payload, field, [v for v in values if not _issue(v, compact)])
    def safe_items(items):
        return [item for item in items if not any(
            is_looping(v) or len(v.split()) > 50
            for v in item.model_dump().values() if isinstance(v, str)
        )]

    payload.revision = safe_items(payload.revision)
    payload.practiceQuestions = safe_items(payload.practiceQuestions)
    for i, concept in enumerate(payload.concepts):
        concept.activeRecall = safe_items(concept.activeRecall)
        seen = set()
        summary = clean_prose(concept.summary)
        concept.summary = summary if summary and not _issue(summary, compact) else None
        kept = []
        for block in concept.blocks:
            reason = None
            if block.type == "code" and (block.language or "").lower() == "mermaid":
                block.type = "diagram"
            if block.type == "diagram":
                if block.flow:
                    try:
                        block.flow.layers()
                    except ValueError:
                        block.flow = None
                if not block.flow:
                    block.content = mermaid_source(block.content)
                    if not block.content:
                        reason = "invalid diagram"
                block.items = [v for v in _unique(block.items or []) if not _issue(v, compact)][:4]
            elif block.type in {"bullet_list", "step_list"}:
                items = block.items or (block.content or "").splitlines()
                if block.type == "bullet_list":
                    items = _unique(items)
                else:
                    items = [cleaned for v in items if (cleaned := clean_prose(v))]
                if not items:
                    continue
                bad = [v for v in items if _issue(v, compact)]
                if bad:
                    valid = [v for v in items if v not in bad]
                    if valid and block.type == "bullet_list":
                        kept.append(block.model_copy(update={"items": valid, "content": None}))
                        items = bad
                    reason = "invalid list"
                block.items, block.content = items, None
            elif block.type in _PROSE and block.content:
                text = clean_prose(block.content)
                if not text:
                    continue
                if block.sourceType == "transcript_quote" and _key(text) not in _key(evidence):
                    reason = "unverified quotation"
                reason = reason or _issue(text, compact)
                if not reason and block.sourceType != "transcript_quote":
                    sentences = _unique(re.split(r"(?<=[.!?])\s+(?=[A-Z])", text))
                    text = " ".join(sentences)
                    if concept.summary and _key(concept.summary) == _key(text):
                        concept.summary = None
                    if block.type == "paragraph" and len(sentences) > 1 and len(text.split()) > 25:
                        block.type, block.items, block.content = "bullet_list", sentences, None
                    else:
                        block.content = text
                    if block.type in {"definition", "intuition", "paragraph"}:
                        key = (_key(text), block.sourceType, block.startTime, block.endTime)
                        if key in seen:
                            continue
                        if len(text) >= 80 and any(
                            key[1:] == old[1:] and SequenceMatcher(None, key[0], old[0]).ratio() > .9
                            for old in seen
                        ):
                            reason = "near duplicate; keep only new supported details"
                        seen.add(key)
            if reason:
                issues[f"{i}.{len(kept)}"] = {
                    "topic": concept.title, "type": block.type, "reason": reason,
                    "excerpt": (block.content or " ".join(block.items or []))[:350],
                    "language": "hinglish" if block.title == "Hinglish intuition" else None,
                }
            kept.append(block)
        if not kept and concept.summary:
            kept.append(ContentBlock(type="definition", content=concept.summary, sourceType="ai_explanation"))
            concept.summary = None
        if kept and not any(b.type == "diagram" for b in kept) and re.search(
            r"\b(class diagram|uml|inheritance|polymorphism|state transitions?|entity relationships?|"
            r"sequence diagram|weighted graph|binary tree|neural network architecture)\b", concept.title, re.I
        ):
            issues[f"{i}.{len(kept)}"] = {
                "topic": concept.title, "type": "diagram", "reason": "missing relationship diagram",
            }
            kept.append(ContentBlock(type="diagram", title=concept.title, sourceType="ai_explanation"))
        concept.blocks = kept
    return issues


def apply_repairs(payload, issues, repair, evidence):
    """Reject invented IDs and bad repairs. Omit only damaged material on failure."""
    by_id = {r.id: r for r in repair.replacements} if repair else {}
    compact = "".join(evidence.lower().split())
    for i, concept in enumerate(payload.concepts):
        kept = []
        for j, block in enumerate(concept.blocks):
            key = f"{i}.{j}"
            if key not in issues:
                kept.append(block)
                continue
            result = by_id.get(key)
            if not result:
                continue
            points = [p for p in _unique(result.points) if len(p.split()) <= 25 and not _issue(p, compact)][:4]
            if block.type == "diagram":
                if source := mermaid_source(result.diagram):
                    kept.append(ContentBlock(type="diagram", diagramType="mermaid", content=source,
                                             title=block.title, sourceType="ai_explanation", items=points))
            elif points:
                kept.append(ContentBlock(type="step_list" if block.type == "step_list" else "bullet_list",
                                         title=block.title, items=points, sourceType="ai_explanation"))
        if not kept and concept.summary:
            kept.append(ContentBlock(type="definition", content=concept.summary, sourceType="ai_explanation"))
            concept.summary = None
        concept.blocks = kept
    payload.concepts = [concept for concept in payload.concepts if concept.blocks]
    if not payload.concepts:
        raise ValueError("No reliable explanation remained after checking this chapter. Please retry.")
