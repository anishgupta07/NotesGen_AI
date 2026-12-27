"""Check draft blocks locally before spending tokens on a single repair batch."""

import re
from difflib import SequenceMatcher

from pydantic import BaseModel, Field

from core.ai.live_notes import clean_prose, is_looping
from core.ai.note_schemas import ChapterGenerationPayload, ContentBlock


class Replacement(BaseModel):
    id: str
    points: list[str] = Field(default_factory=list)
    diagram: str | None = None


class QualityRepair(BaseModel):
    replacements: list[Replacement]


_HEADER = re.compile(
    r"^(?:(?:flowchart|graph)\s+(?:TD|TB|BT|LR|RL)|sequenceDiagram|classDiagram|"
    r"stateDiagram(?:-v2)?|erDiagram|mindmap|xychart(?:-beta)?|architecture-beta)\b"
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


_LIST_PREFIX = re.compile(r"^(?:step\s*\d+\s*[:.\-–—]\s*|\d{1,2}[.)]\s+|[•●◦▪]\s+|[-*]\s+(?=[A-Za-z]))", re.I)


def strip_list_prefix(text: str) -> str:
    """Remove accidental leading 'Step 1:', '1. ', '2) ', '-', or '•' markers while keeping negative numbers."""
    value = (text or "").strip()
    while True:
        updated = _LIST_PREFIX.sub("", value).strip()
        if updated == value:
            return updated
        value = updated


_DOUBLE_TICK_WRAPPER = re.compile(r"``\s*`([^`\n]+?)`\s*``")


def _find_inline_close(text: str, start: int, delim: str) -> int:
    j = start
    length = len(text)
    while j < length:
        ch = text[j]
        if ch == "\n":
            return -1
        if ch == "`":
            if j + 1 < length and text[j + 1] == "`":
                close_double = text.find("``", j + 2)
                if close_double != -1 and "\n" not in text[j + 2 : close_double]:
                    j = close_double + 2
                    continue
                j += 2
                continue
            close_tick = text.find("`", j + 1)
            if close_tick != -1 and "\n" not in text[j + 1 : close_tick]:
                j = close_tick + 1
                continue
            j += 1
            continue
        if text.startswith(delim, j):
            if delim == "==" and j + 2 < length and text[j + 2] == "=":
                j += 3
                continue
            if j > start and not text[j - 1].isspace():
                return j
        j += 1
    return -1


def tokenize_inline(text: str, *, allow_highlight: bool = True) -> list[tuple]:
    """Single-pass recursive tokenizer for **bold**, `code`, and ==highlight==."""
    normalized = _DOUBLE_TICK_WRAPPER.sub(lambda m: f"`{m.group(1).strip()}`", text or "")

    def scan(src: str, allow_bold: bool, allow_hl: bool) -> list[tuple]:
        tokens: list[tuple] = []
        buf: list[str] = []

        def flush() -> None:
            if buf:
                tokens.append(("text", "".join(buf)))
                buf.clear()

        i = 0
        n = len(src)
        while i < n:
            ch = src[i]
            if ch == "`":
                if i + 1 < n and src[i + 1] == "`":
                    close_double = src.find("``", i + 2)
                    if close_double != -1 and "\n" not in src[i + 2 : close_double]:
                        inner = src[i + 2 : close_double].strip()
                        flush()
                        if inner:
                            tokens.append(("code", inner))
                        i = close_double + 2
                        continue
                    i += 2
                    continue
                close_tick = src.find("`", i + 1)
                if close_tick != -1 and "\n" not in src[i + 1 : close_tick]:
                    inner = src[i + 1 : close_tick].strip()
                    flush()
                    if inner:
                        tokens.append(("code", inner))
                    i = close_tick + 1
                    continue
                buf.append(ch)
                i += 1
                continue

            if ch == "=" and i + 1 < n and src[i + 1] == "=":
                if i + 2 < n and src[i + 2] == "=":
                    buf.append("===")
                    i += 3
                    continue
                if i + 2 < n and not src[i + 2].isspace():
                    close = _find_inline_close(src, i + 2, "==")
                    if close != -1:
                        flush()
                        children = scan(src[i + 2 : close], allow_bold, False)
                        if children:
                            tokens.append(("highlight" if allow_hl else "bold", children))
                        i = close + 2
                        continue
                buf.append("==")
                i += 2
                continue

            if allow_bold and ch == "*" and i + 1 < n and src[i + 1] == "*":
                if i + 2 < n and not src[i + 2].isspace():
                    close = _find_inline_close(src, i + 2, "**")
                    if close != -1:
                        flush()
                        children = scan(src[i + 2 : close], False, allow_hl)
                        if children:
                            tokens.append(("bold", children))
                        i = close + 2
                        continue
                buf.append("**")
                i += 2
                continue

            buf.append(ch)
            i += 1
        flush()
        return tokens

    return scan(normalized, True, allow_highlight)


def strip_inline_markup(text: str) -> str:
    """Remove paired inline markers (**bold**, `code`, ==highlight==) while keeping x == y and 2 * 3 intact."""
    def flatten(tokens: list[tuple]) -> str:
        return "".join(val if kind in ("text", "code") else flatten(val) for kind, val in tokens)

    return flatten(tokenize_inline(text or ""))


def _unique(lines, *, strip_prefix: bool = False):
    cleaned = []
    for line in lines:
        text = clean_prose(line)
        if strip_prefix and text:
            text = strip_list_prefix(text)
        if text:
            cleaned.append(text)
    return list(dict.fromkeys(cleaned))


def _issue(text, evidence, *, max_words: int = 180):
    if is_looping(text) or _PROMISE.search(text):
        return "repetition or unsupported guarantee"
    if len(text.split()) > max_words:
        return "too long"
    for number in re.findall(r"\b\d+(?:\.\d+)?\s*(?:%|ms\b|GB\b|MB\b|million\b|billion\b)", text, flags=re.I):
        value = re.escape("".join(number.lower().split()))
        if not re.search(r"(?<![\d.])" + value, evidence):
            return "unverified measurement"
    return None


def compact_points(payload: ChapterGenerationPayload) -> None:
    """Retain concise recall points and language pairs even if a draft overproduces."""
    payload.objectives = []
    payload.prerequisites = []
    for concept in payload.concepts:
        kept = []
        seen = set()
        paired = {"Hinglish intuition", "English explanation", "Translation unavailable"}
        for block in concept.blocks:
            if block.title in paired and (block.content or block.items):
                kept.append(block)
                seen.update(_key(line) for line in block.items or [block.content])
        remaining = 2
        for block in concept.blocks:
            if block in kept or block.type not in {
                "bullet_list", "definition", "key_takeaway", "formula", "step_list",
                "paragraph", "intuition", "observation", "solution", "warning",
            }:
                continue
            if not remaining:
                break
            values = block.items or [block.content]
            points = []
            for line in values:
                if line and _key(line) not in seen and len(line.split()) <= 25:
                    points.append(line)
                    seen.add(_key(line))
                    remaining -= 1
                    if not remaining:
                        break
            if points:
                kept.append(block if block.type == "formula" else block.model_copy(
                    update={"type": "bullet_list", "items": points, "content": None, "title": None}
                ))
        if not kept:
            fallback = concept.summary or next(
                (b.content for b in concept.blocks if b.content and b.type in _PROSE), None
            )
            if fallback:
                kept.append(ContentBlock(type="bullet_list", items=[fallback], sourceType="ai_explanation"))
        concept.summary = None
        concept.blocks = kept
    payload.concepts = [c for c in payload.concepts if c.blocks][:3]


def inspect_chapter(payload: ChapterGenerationPayload, evidence: str, *, quick: bool = False) -> dict:
    """Keep usable blocks in place. Return only the locations needing model help."""
    issues = {}
    max_words = 50 if quick else 180
    compact = "".join(evidence.lower().split())
    for field in ("objectives", "prerequisites", "takeaways"):
        values = _unique(getattr(payload, field), strip_prefix=True)
        setattr(payload, field, [v for v in values if not _issue(v, compact, max_words=max_words)])

    def safe_items(items):
        return [item for item in items if not any(
            is_looping(v) or len(v.split()) > max_words
            for v in item.model_dump().values() if isinstance(v, str)
        )]

    payload.revision = safe_items(payload.revision)
    payload.practiceQuestions = safe_items(payload.practiceQuestions)
    for i, concept in enumerate(payload.concepts):
        concept.activeRecall = safe_items(concept.activeRecall)
        seen = set()
        summary = clean_prose(concept.summary)
        concept.summary = summary if summary and not _issue(summary, compact, max_words=max_words) else None
        kept = []
        for block in concept.blocks:
            reason = None
            if block.type == "code" and (block.language or "").lower() == "mermaid":
                block.type = "diagram"
            if block.type == "diagram":
                if block.flow:
                    try:
                        block.flow.layers()
                        block.flow.steps = [strip_list_prefix(s) for s in block.flow.steps if strip_list_prefix(s)]
                    except ValueError:
                        block.flow = None
                if not block.flow:
                    block.content = mermaid_source(block.content)
                    if not block.content:
                        reason = "invalid diagram"
                block.items = [v for v in _unique(block.items or [], strip_prefix=True) if not _issue(v, compact, max_words=max_words)][:4]
            elif block.type in {"bullet_list", "step_list"}:
                items = block.items or (block.content or "").splitlines()
                if block.type == "bullet_list":
                    items = _unique(items, strip_prefix=True)
                else:
                    items = [
                        cleaned_item for v in items
                        if (cleaned := clean_prose(v)) and (cleaned_item := strip_list_prefix(cleaned))
                    ]
                if not items:
                    continue
                bad = [v for v in items if _issue(v, compact, max_words=max_words)]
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
                reason = reason or _issue(text, compact, max_words=max_words)
                if not reason and block.sourceType != "transcript_quote":
                    sentences = _unique(re.split(r"(?<=[.!?])\s+(?=[A-Z])", text))
                    text = " ".join(sentences)
                    if concept.summary and _key(concept.summary) == _key(text):
                        concept.summary = None
                    # Preserve clean 2-4 sentence teaching paragraphs as prose in detailed mode.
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
        if not quick and kept and not any(b.type == "diagram" for b in kept) and re.search(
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
            points = [p for p in _unique(result.points, strip_prefix=True) if len(p.split()) <= 80 and not _issue(p, compact, max_words=180)][:4]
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
