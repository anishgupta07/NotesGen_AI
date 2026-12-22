"""Latest ephemeral draft per running job. Only authenticated job readers receive it."""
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


def collect_chapter(chunks, job_id, title, provider):
    """Publish readable snapshots without writing partial model JSON to the database."""
    clear_draft(job_id)
    raw = ""
    last = None
    next_update = 0
    usage_chunk = None
    for last in chunks:
        if getattr(last, "usage_metadata", None) or (getattr(last, "response_metadata", None) or {}).get("token_usage"):
            usage_chunk = last
        delta = last.text if provider == "gemini" else stream_text(last.content)
        if not delta:
            continue
        raw += delta
        if monotonic() >= next_update:
            text = _readable(raw)
            if text:
                with _lock:
                    _drafts[job_id] = {"title": title, "text": text}
            next_update = monotonic() + 0.08
    if not raw.strip():
        raise ValueError("The provider returned an empty chapter.")
    return usage_chunk if usage_chunk is not None else last, raw
