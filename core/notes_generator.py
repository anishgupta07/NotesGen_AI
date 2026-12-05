"""Structured, subject-aware notes generation engine with Pydantic validation & bounded repair."""

from __future__ import annotations

import json
import logging
import re
import time
from typing import Callable, List, Optional

from google.genai import types
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langsmith import traceable

from core.config import get_settings
from core.prompts import (
    CHEATSHEET_PROMPT,
    CONTINUE_NOTES_PROMPT,
    DETAILED_NOTES_PROMPT,
    build_chapter_notes_prompt,
    build_outline_prompt,
    detect_subject_template,
    get_language_instruction,
)
from core.provider_router import (
    extract_and_log_token_usage,
    extract_text_from_llm_response,
    get_gemini_client,
    get_text_llm,
    log_rate_limit_diagnostic,
)
from core.rate_limiter import retry_with_backoff
from core.schemas import (
    Chapter,
    ChapterGenerationPayload,
    ChapterOutlineItem,
    Concept,
    ContentBlock,
    CoverageReport,
    LectureDocument,
    LectureOutlineResponse,
    PracticeQuestion,
    RevisionItem,
    SourceMetadata,
    SourceReference,
    SubjectTemplate,
    render_lecture_document_to_markdown,
)
from core.youtube_helper import parse_time_str_to_seconds

logger = logging.getLogger("notesgen.notes_generator")

SAFE_CHUNK_SIZE = 9000
SAFE_MAX_TOKENS = 2400
CONTINUATION_THRESHOLD = int(SAFE_MAX_TOKENS * 0.9)
MAX_CONTINUATIONS = 2


def _clean_json(raw: str) -> str:
    cleaned = (raw or "").strip()
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.MULTILINE).strip()
    return cleaned


def _invoke_structured_json(
    system_prompt: str,
    user_prompt: str,
    schema_cls,
    step_name: str,
    light: bool = False,
    job_id: Optional[str] = None,
):
    """Call Gemini (with native response_schema) or Groq (with JSON repair) to produce a validated Pydantic object."""
    settings = get_settings()

    # 1. Prefer Gemini native structured output when GEMINI_API_KEY is available
    if settings.has_gemini():
        client = get_gemini_client(timeout_ms=60000)
        gemini_err: Optional[Exception] = None
        for model_name in settings.get_gemini_model_candidates(light=light):
            try:
                resp = retry_with_backoff(
                    lambda m=model_name: client.models.generate_content(
                        model=m,
                        contents=user_prompt,
                        config=types.GenerateContentConfig(
                            system_instruction=system_prompt,
                            response_mime_type="application/json",
                            response_schema=schema_cls,
                            temperature=0.15,
                        ),
                    ),
                    provider="gemini",
                    max_attempts=2,
                )
                extract_and_log_token_usage(resp, model_name=model_name, step_name=step_name, job_id=job_id)
                raw = _clean_json(getattr(resp, "text", "") or "")
                return schema_cls.model_validate_json(raw)
            except Exception as exc:
                gemini_err = exc
                log_rate_limit_diagnostic(exc, model_name)
                continue

        if not settings.has_groq() and gemini_err is not None:
            raise gemini_err

    # 2. Groq / LangChain JSON generation + schema validation + bounded repair
    if settings.has_groq():
        llm = get_text_llm(temperature=0.15, light=light, max_tokens=3200, prefer_provider="groq")
        schema_json = json.dumps(schema_cls.model_json_schema(), indent=2)
        strict_system = (
            f"{system_prompt}\n\n"
            f"OUTPUT REQUIREMENT: Return ONLY a single valid JSON object conforming strictly to this JSON Schema:\n"
            f"{schema_json[:6000]}"
        )
        resp = retry_with_backoff(
            lambda: llm.invoke([SystemMessage(content=strict_system), HumanMessage(content=user_prompt)]),
            provider="groq",
            max_attempts=3,
        )
        extract_and_log_token_usage(
            resp,
            model_name=getattr(llm, "model_name", settings.groq_model),
            step_name=step_name,
            job_id=job_id,
        )
        raw = _clean_json(extract_text_from_llm_response(resp.content))
        try:
            return schema_cls.model_validate_json(raw)
        except Exception as parse_err:
            repair_llm = get_text_llm(temperature=0.0, light=True, max_tokens=3200, prefer_provider="groq")
            repair_resp = retry_with_backoff(
                lambda: repair_llm.invoke(
                    [
                        SystemMessage(
                            content="Repair the malformed JSON so it strictly matches the target JSON schema. Output ONLY JSON."
                        ),
                        HumanMessage(content=f"Validation error: {parse_err}\n\nMalformed JSON:\n{raw[:10000]}"),
                    ]
                ),
                provider="groq",
                max_attempts=2,
            )
            return schema_cls.model_validate_json(_clean_json(extract_text_from_llm_response(repair_resp.content)))

    raise ValueError("No server AI provider is configured (GEMINI_API_KEY or GROQ_API_KEY).")


def _slice_evidence_for_chapter(evidence_text: str, start_time: int, end_time: int) -> str:
    """Extract timestamped lines belonging to a chapter window with small surrounding context."""
    lines = evidence_text.splitlines()
    if not lines:
        return ""
    ts_re = re.compile(r"^\[(?:(\d+):)?(\d+):(\d+)")
    selected: List[str] = []
    current_sec = 0
    window_start = max(0, start_time - 20)
    window_end = end_time + 20 if end_time > start_time else float("inf")

    for line in lines:
        m = ts_re.match(line.strip())
        if m:
            h, mins, secs = m.groups()
            current_sec = (int(h) * 3600 if h else 0) + int(mins) * 60 + int(secs)
        if window_start <= current_sec <= window_end:
            selected.append(line)

    if len("\n".join(selected)) < 120:
        return evidence_text[:9000]
    return "\n".join(selected)[:11000]


def _build_fallback_outline(evidence_text: str, subject_hint: Optional[str]) -> LectureOutlineResponse:
    ts_matches = re.findall(r"\[(?:(\d+):)?(\d+):(\d+)", evidence_text)
    max_sec = 300
    if ts_matches:
        h, m, s = ts_matches[-1]
        max_sec = max(60, (int(h) * 3600 if h else 0) + int(m) * 60 + int(s))
    template = detect_subject_template((subject_hint or "") + " " + evidence_text[:1000])
    return LectureOutlineResponse(
        title="Lecture Study Notes",
        subject=subject_hint or "Computer Science",
        detectedTemplate=template,
        chapters=[
            ChapterOutlineItem(
                id="chapter-1",
                title="Core Concepts & Walkthrough",
                startTime=0,
                endTime=max_sec,
                topicSummary="Main lecture concepts and examples.",
            )
        ],
    )


def _compute_coverage_report(
    chapters: List[Chapter],
    outline_chapters: List[ChapterOutlineItem],
) -> CoverageReport:
    total_outline = max(1, len(outline_chapters))
    covered = sum(1 for c in chapters if c.concepts)
    concepts_count = sum(len(c.concepts) for c in chapters)
    analogies_count = sum(
        1
        for c in chapters
        for concept in c.concepts
        for blk in concept.blocks
        if blk.type == "analogy" and blk.sourceType == "instructor"
    )
    source_backed = sum(
        1
        for c in chapters
        if any(concept.sourceReferences for concept in c.concepts) or c.endTime > c.startTime
    )
    ratio = round(min(1.0, covered / total_outline), 2)
    return CoverageReport(
        measuredCoverageRatio=ratio,
        chaptersCovered=covered,
        conceptsCount=concepts_count,
        instructorAnalogiesCount=analogies_count,
        sourceBackedChapters=source_backed,
        notes=(
            f"Generated {covered}/{total_outline} identified chapters with {concepts_count} structured concepts."
            if covered < total_outline
            else f"All {covered} identified topic chapters were structured with {concepts_count} concepts."
        ),
    )


@traceable(name="generate_structured_lecture", run_type="chain")
def generate_structured_lecture(
    evidence_text: str,
    language: str = "english",
    note_style: str = "detailed",
    source_meta: Optional[SourceMetadata] = None,
    subject_hint: Optional[str] = None,
    job_id: Optional[str] = None,
    on_outline_ready: Optional[Callable[[LectureOutlineResponse], None]] = None,
    on_chapter_ready: Optional[Callable[[Chapter, int, int], None]] = None,
    is_cancelled: Optional[Callable[[], bool]] = None,
) -> LectureDocument:
    """Generate a full LectureDocument (outline -> per-chapter structured notes -> revision & practice)."""
    source = source_meta or SourceMetadata()
    outline_prompt = build_outline_prompt(language=language, subject_hint=subject_hint)

    try:
        outline = _invoke_structured_json(
            system_prompt=outline_prompt,
            user_prompt=f"Video title hint: {source.title or 'Unknown'}\n\nLecture Evidence:\n{evidence_text[:18000]}",
            schema_cls=LectureOutlineResponse,
            step_name="Chapter Outline",
            light=True,
            job_id=job_id,
        )
    except Exception as exc:
        logger.warning("Outline extraction fell back to single-chapter outline: %s", exc)
        outline = _build_fallback_outline(evidence_text, subject_hint)

    if not outline.chapters:
        outline = _build_fallback_outline(evidence_text, subject_hint)

    # Cap chapter count to keep generation reliable within timeouts and quotas
    outline_chapters = outline.chapters[:10]
    if source.title and outline.title in {"Lecture Study Notes", "Untitled", ""}:
        outline.title = source.title

    detected_template: SubjectTemplate = outline.detectedTemplate or detect_subject_template(
        f"{outline.subject} {outline.title} {evidence_text[:800]}"
    )

    if on_outline_ready:
        on_outline_ready(outline)

    chapters: List[Chapter] = []
    total_chapters = len(outline_chapters)

    for idx, ch_item in enumerate(outline_chapters):
        if is_cancelled and is_cancelled():
            break

        ch_id = ch_item.id or f"chapter-{idx + 1}"
        slice_text = _slice_evidence_for_chapter(evidence_text, ch_item.startTime, ch_item.endTime)
        ch_prompt = build_chapter_notes_prompt(
            chapter_title=ch_item.title,
            start_time=ch_item.startTime,
            end_time=ch_item.endTime,
            language=language,
            template=detected_template,
            note_style=note_style,
        )

        try:
            payload = _invoke_structured_json(
                system_prompt=ch_prompt,
                user_prompt=(
                    f"Chapter Summary: {ch_item.topicSummary}\n\n"
                    f"Timestamped Lecture Evidence:\n{slice_text}"
                ),
                schema_cls=ChapterGenerationPayload,
                step_name=f"Chapter {idx + 1}/{total_chapters}",
                light=False,
                job_id=job_id,
            )
        except Exception as ch_err:
            logger.error("Chapter %s generation failed (%s); preserving completed chapters.", ch_id, ch_err)
            if chapters:
                break
            raise

        # Ensure IDs and chapter references are normalized
        for c_idx, concept in enumerate(payload.concepts):
            if not concept.id:
                concept.id = f"{ch_id}-concept-{c_idx + 1}"
            if not concept.sourceReferences:
                concept.sourceReferences = [SourceReference(startTime=ch_item.startTime, endTime=ch_item.endTime)]

        for r_idx, rev in enumerate(payload.revision):
            if not rev.id:
                rev.id = f"{ch_id}-rev-{r_idx + 1}"
            rev.chapterId = ch_id

        for q_idx, q in enumerate(payload.practiceQuestions):
            if not q.id:
                q.id = f"{ch_id}-q-{q_idx + 1}"
            if q.timestamp is None:
                q.timestamp = ch_item.startTime

        chapter_obj = Chapter(
            id=ch_id,
            title=ch_item.title,
            startTime=ch_item.startTime,
            endTime=max(ch_item.endTime, ch_item.startTime),
            objectives=payload.objectives,
            prerequisites=payload.prerequisites,
            concepts=payload.concepts,
            takeaways=payload.takeaways,
            revision=payload.revision,
            practiceQuestions=payload.practiceQuestions,
        )
        chapters.append(chapter_obj)

        if on_chapter_ready:
            on_chapter_ready(chapter_obj, idx + 1, total_chapters)

        if idx < total_chapters - 1:
            time.sleep(0.35)

    # Aggregate revision items and practice bank directly from chapters (no extra API call needed)
    revision_summary: List[RevisionItem] = []
    practice_bank: List[PracticeQuestion] = []
    for ch in chapters:
        if ch.takeaways:
            revision_summary.append(
                RevisionItem(
                    id=f"{ch.id}-summary",
                    chapterId=ch.id,
                    title=f"{ch.title} — Key Summary",
                    type="summary",
                    content=" • ".join(ch.takeaways),
                )
            )
        revision_summary.extend(ch.revision)
        practice_bank.extend(ch.practiceQuestions)
        for concept in ch.concepts:
            practice_bank.extend(concept.activeRecall)

    coverage = _compute_coverage_report(chapters, outline_chapters)

    return LectureDocument(
        schemaVersion=2,
        title=outline.title,
        subject=subject_hint or outline.subject or "General",
        detectedTemplate=detected_template,
        language=language,
        source=source,
        chapters=chapters,
        revisionSummary=revision_summary,
        practiceBank=practice_bank,
        evidenceTranscript=evidence_text,
        coverage=coverage,
    )


# ─── Backward-Compatible Text Notes Generator (app.py / main.py / legacy tests) ─


def get_prompt_by_style(style: str):
    if style in {"cheatsheet", "cheat_sheet"}:
        return CHEATSHEET_PROMPT
    return DETAILED_NOTES_PROMPT


def generate_video_notes(
    transcript: str,
    style: str = "detailed",
    language: str = "hinglish",
    groq_api_key: Optional[str] = None,
) -> str:
    """Legacy Markdown generator preserved for CLI / Streamlit entrypoints using server-managed providers."""
    _ = groq_api_key
    prompt = get_prompt_by_style(style)
    lang_inst = get_language_instruction(language)
    llm = get_text_llm(temperature=0.2, max_tokens=SAFE_MAX_TOKENS)

    def _run_chunk(text_chunk: str) -> str:
        pv = prompt.invoke({"text": text_chunk, "language_instruction": lang_inst})
        response = retry_with_backoff(lambda: llm.invoke(pv), provider="groq", max_attempts=2)
        usage = extract_and_log_token_usage(response, model_name=getattr(llm, "model_name", "llm"), step_name="Legacy Notes")
        parts = [extract_text_from_llm_response(response.content)]
        for _ in range(MAX_CONTINUATIONS):
            if usage.get("completion_tokens", 0) < CONTINUATION_THRESHOLD:
                break
            cont_pv = CONTINUE_NOTES_PROMPT.invoke(
                {
                    "text": text_chunk,
                    "language_instruction": lang_inst,
                    "existing_notes": "\n\n".join(parts),
                }
            )
            cont_resp = retry_with_backoff(lambda: llm.invoke(cont_pv), provider="groq", max_attempts=2)
            usage = extract_and_log_token_usage(cont_resp, model_name="llm", step_name="Notes Continuation")
            cont_text = extract_text_from_llm_response(cont_resp.content).strip()
            if not cont_text:
                break
            parts.append(cont_text)
        return "\n\n".join(p.strip() for p in parts if p and p.strip())

    if len(transcript) <= SAFE_CHUNK_SIZE:
        return _run_chunk(transcript)

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=SAFE_CHUNK_SIZE,
        chunk_overlap=500,
        separators=["\n[", "\n", " "],
    )
    chunks = splitter.split_text(transcript)
    return "\n\n---\n\n".join(_run_chunk(c) for c in chunks)


__all__ = [
    "generate_structured_lecture",
    "generate_video_notes",
    "render_lecture_document_to_markdown",
    "parse_time_str_to_seconds",
]
