"""Latest ephemeral draft per running job. Only authenticated job readers receive it."""
import logging
import re
from threading import Lock
from time import monotonic

from pydantic_core import from_json

from core.ai.provider_router import stream_text

_lock = Lock()
_drafts = {}


def get_draft(job_id):
    with _lock:
        return _drafts.get(job_id)


def clear_draft(job_id):
    with _lock:
        _drafts.pop(job_id, None)


_EDITOR_NOTE = re.compile(
    r"^(?:wait[\s,.:—-]*)?(?:let me|i (?:need to|should|must|will)|i['’]ll)\b"
    r".*?\b(?:diagram block|flow object|json|schema|output format|formatting|previous response)\b",
    re.I,
)


def clean_prose(text):
    if not text:
        return text
    return "\n".join(line for line in text.split("\n") if not _EDITOR_NOTE.match(line.strip())).strip()


def _readable(raw):
    try:
        doc = from_json(raw, allow_partial="trailing-strings")
    except (ValueError, TypeError):
        return ""
    if not isinstance(doc, dict):
        return ""
    lines = []

    def add(value):
        if isinstance(value, str) and value.strip():
            if cleaned := clean_prose(value):
                lines.append(cleaned)

    def items(value):
        return value if isinstance(value, list) else []

    for objective in items(doc.get("objectives")):
        add(objective)
    for concept in items(doc.get("concepts")):
        if not isinstance(concept, dict):
            continue
        add(concept.get("title"))
        add(concept.get("hinglishExplanation"))
        add(concept.get("englishExplanation"))
        add(concept.get("summary"))
        for block in items(concept.get("blocks")):
            if not isinstance(block, dict):
                continue
            add(block.get("title"))
            if block.get("type") != "diagram":
                add(block.get("content"))
            for item in items(block.get("items")):
                add(item)
    for takeaway in items(doc.get("takeaways")):
        add(takeaway)
    return "\n\n".join(lines)


class RepetitiveOutput(ValueError):
    """Stop a looping chapter before publishing more text or attempting JSON repair."""


logger = logging.getLogger("notesgen.live_notes")

# Stay inside a single prose string. Avoid repeated numbers in dry runs and formulas.
_LOOP = re.compile(
    r"\b(?:([^\W\d_]{3,}\s+)\1{5,}|((?:[^\W\d_]+[ ,.?!;:\s-]+){4,32})\2{2,}"
    r"|((?:[^\W\d_]+[ ,.?!;:\s-]+){2,3})\3{4,})", re.I,
)


def find_loop(text: str) -> str | None:
    match = _LOOP.search(text + " ")
    return match.group(0)[:240] if match else None


def is_looping(text: str) -> bool:
    return find_loop(text) is not None


def collect_chapter(chunks, job_id, title, provider):
    """Publish readable snapshots without writing partial model JSON to the database."""
    clear_draft(job_id)
    raw = ""
    last = None
    next_update = 0
    usage_chunk = None
    checked = 0
    for last in chunks:
        if getattr(last, "usage_metadata", None) or (getattr(last, "response_metadata", None) or {}).get("token_usage"):
            usage_chunk = last
        delta = last.text if provider == "gemini" else stream_text(last.content)
        if not delta:
            continue
        raw += delta
        # Include overlap for phrases split across response chunks.
        if len(raw) - checked >= 96 or monotonic() >= next_update:
            if snippet := find_loop(raw[max(0, checked - 1500):]):
                logger.warning("[LoopDetected] job=%s provider=%s title=%r snippet=%r", job_id, provider, title, snippet)
                clear_draft(job_id)
                close = getattr(chunks, "close", None)
                if close:
                    close()
                raise RepetitiveOutput("Repeated lecture text detected. Please retry this chapter.")
            checked = len(raw)
        if monotonic() >= next_update:
            text = _readable(raw)
            if text:
                with _lock:
                    _drafts[job_id] = {"title": title, "text": text}
            next_update = monotonic() + 0.08
    if snippet := find_loop(raw[max(0, checked - 1500):]):
        logger.warning("[LoopDetected] job=%s provider=%s title=%r snippet=%r", job_id, provider, title, snippet)
        clear_draft(job_id)
        raise RepetitiveOutput("Repeated lecture text detected. Please retry this chapter.")
    if not raw.strip():
        raise ValueError("The provider returned an empty chapter.")
    return usage_chunk if usage_chunk is not None else last, raw
