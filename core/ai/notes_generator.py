"""Structured, subject-aware notes generation engine with Pydantic validation & bounded repair."""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
from typing import Callable, List, Optional

from google.genai import types
from langchain_core.messages import HumanMessage, SystemMessage
from langsmith import traceable

from core.ai.live_notes import RepetitiveOutput, clean_prose, clear_draft, collect_chapter
from core.ai.prompts import render_prompt
from core.ai.quality import mermaid_source
from core.ai.provider_router import (
    build_thinking_config,
    extract_and_log_token_usage,
    extract_text_from_llm_response,
    get_gemini_client,
    get_text_llm,
    log_gemini_generation_meta,
    log_rate_limit_diagnostic,
)
from core.ai.note_schemas import (
    Chapter,
    ChapterGenerationPayload,
    ChapterOutlineItem,
    Concept,
    ContentBlock,
    BilingualPayload,
    EnglishRepair,
    CoverageReport,
    FlowDiagram,
    LectureDocument,
    LectureOutlineResponse,
    PracticeQuestion,
    RevisionItem,
    SourceMetadata,
    SourceReference,
    render_lecture_document_to_markdown,
)
from core.config import get_settings
from core.media.youtube_helper import parse_time_str_to_seconds
from core.security.rate_limiter import retry_with_backoff

logger = logging.getLogger("notesgen.notes_generator")


def generate_concept_flow(concept: dict, language: str) -> FlowDiagram:
    evidence = {key: concept.get(key) for key in ("title", "summary")}
    evidence["blocks"] = [b for b in concept.get("blocks", []) if b.get("type") != "diagram"]
    flow = _invoke_structured_json(
        system_prompt=render_prompt(
            "diagrams", "system", rules=render_prompt("diagrams", "rules"),
            language=language if language != "bilingual" else "English",
        ),
        user_prompt=json.dumps(evidence, ensure_ascii=False)[:10000],
        schema_cls=FlowDiagram, light=True, step_name="Concept flow",
    )
    flow.layers()
    return flow


def _clean_json(raw: str) -> str:
    cleaned = (raw or "").strip()
    if cleaned and not cleaned.startswith(("{", "[")):
        fenced = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", cleaned, flags=re.IGNORECASE)
        if fenced:
            return fenced.group(1).strip()
    return re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.MULTILINE | re.IGNORECASE).strip()


def _invoke_structured_json(
    system_prompt: str,
    user_prompt: str,
    schema_cls,
    step_name: str,
    light: bool = False,
    job_id: Optional[str] = None,
    draft_title: Optional[str] = None,
    temperature: float = 0.15,
):
    """Call Gemini (with native response_schema) or Groq (with JSON repair) to produce a validated Pydantic object."""
    settings = get_settings()

    def groq_request():
        llm = get_text_llm(
            temperature=temperature,
            light=light,
            max_tokens=3200 if light else 4096,
            prefer_provider="groq",
            exclude_providers={"gemini"},
        )
        schema_json = json.dumps(schema_cls.model_json_schema(), separators=(",", ":"))
        strict_system = render_prompt("structured", "system", system_prompt=system_prompt, schema=schema_json)

        def request_groq():
            messages = [SystemMessage(content=strict_system), HumanMessage(content=user_prompt)]
            if job_id and draft_title:
                return collect_chapter(llm.stream(messages), job_id, draft_title, "groq")
            response = llm.invoke(messages)
            return response, extract_text_from_llm_response(response.content)

        resp, raw = retry_with_backoff(request_groq, provider="groq", max_attempts=2)
        extract_and_log_token_usage(
            resp,
            model_name=settings.groq_light_model if light else settings.groq_model,
            step_name=step_name,
            job_id=job_id,
        )
        raw = _clean_json(raw)
        try:
            return schema_cls.model_validate_json(raw)
        except Exception as parse_err:
            resp_meta = getattr(resp, "response_metadata", None) or {}
            finish_reason = resp_meta.get("finish_reason") or resp_meta.get("stop_reason") or "-"
            model_used = settings.groq_light_model if light else settings.groq_model
            logger.warning(
                "[StructuredRepair] step=%s provider=groq model=%s finishReason=%s error=%s",
                step_name, model_used, finish_reason, str(parse_err)[:300],
            )
            repair_llm = get_text_llm(
                temperature=0.0,
                light=True,
                max_tokens=3200 if light else 4096,
                prefer_provider="groq",
                exclude_providers={"gemini"},
            )
            repair_resp = retry_with_backoff(
                lambda: repair_llm.invoke(
                    [
                        SystemMessage(content=render_prompt("structured", "repair", schema=schema_json)),
                        HumanMessage(content=render_prompt("structured", "invalid", error=parse_err, raw=raw[:10000])),
                    ]
                ),
                provider="groq",
                max_attempts=2,
            )
            extract_and_log_token_usage(repair_resp, settings.groq_light_model, "JSON repair", job_id)
            return schema_cls.model_validate_json(_clean_json(extract_text_from_llm_response(repair_resp.content)))

    def gemini_request():
        client = get_gemini_client(timeout_ms=60000)
        gemini_err: Optional[Exception] = None
        for model_name in settings.get_gemini_model_candidates(light=light):
            try:
                def request_gemini():
                    thinking = build_thinking_config(model_name, light=light)
                    params = dict(
                        model=model_name, contents=user_prompt,
                        config=types.GenerateContentConfig(
                            system_instruction=system_prompt, response_mime_type="application/json",
                            response_schema=schema_cls, temperature=temperature, max_output_tokens=16384,
                            thinking_config=thinking,
                        ),
                    )
                    if job_id and draft_title:
                        return collect_chapter(client.models.generate_content_stream(**params),
                                               job_id, draft_title, "gemini")
                    response = client.models.generate_content(**params)
                    return response, response.text or ""

                resp, raw = retry_with_backoff(request_gemini, provider="gemini", max_attempts=2)
                log_gemini_generation_meta(resp, model_name=model_name, step_name=step_name)
                extract_and_log_token_usage(resp, model_name=model_name, step_name=step_name, job_id=job_id)
                raw = _clean_json(raw)
                try:
                    return schema_cls.model_validate_json(raw)
                except Exception as parse_err:
                    candidates = getattr(resp, "candidates", None)
                    finish_reason = "-"
                    if isinstance(candidates, (list, tuple)) and candidates:
                        raw_reason = getattr(candidates[0], "finish_reason", None)
                        finish_reason = getattr(raw_reason, "name", None) or str(raw_reason or "-")
                    logger.warning(
                        "[StructuredValidationFailed] step=%s provider=gemini model=%s finishReason=%s error=%s",
                        step_name, model_name, finish_reason, str(parse_err)[:300],
                    )
                    raise
            except RepetitiveOutput:
                raise
            except Exception as exc:
                gemini_err = exc
                log_rate_limit_diagnostic(exc, model_name)
                continue

        if gemini_err is not None:
            raise gemini_err

    choices = []
    if settings.has_groq():
        choices.append(groq_request)
    if settings.has_gemini():
        choices.append(gemini_request)
    if os.getenv("NOTES_TEXT_PROVIDER", "groq").lower() == "gemini":
        choices.reverse()
    for index, request in enumerate(choices):
        try:
            return request()
        except RepetitiveOutput:
            raise
        except Exception:
            if index + 1 == len(choices):
                raise
            logger.warning("Switching text provider after %s failed", request.__name__)
            clear_draft(job_id)

    raise ValueError("No server AI provider is configured (GEMINI_API_KEY or GROQ_API_KEY).")


_STAMP = re.compile(r"(?m)^\s*\[(\d+(?::\d+){1,2})(?:\s*-\s*(\d+(?::\d+){1,2}))?\]")


def _evidence_windows(text: str, limit: int = 10500) -> List[str]:
    """Keep timestamped segments together and carry the timestamp across long lines."""
    windows = []
    current = ""
    for segment in re.split(r"(?m)(?=^\[\d+:)", text):
        if not segment.strip():
            continue
        if len(current) + len(segment) > limit and current:
            windows.append(current)
            current = ""
        match = _STAMP.match(segment)
        prefix = match.group().strip() + " " if match else ""
        if len(prefix) >= limit:
            raise ValueError("Invalid evidence timestamp length.")
        while len(segment) > limit:
            boundary = segment.rfind(" ", limit // 2, limit)
            boundary = boundary if boundary > len(prefix) else limit
            windows.append(segment[:boundary])
            segment = prefix + segment[boundary:]
        current += segment
    if current.strip():
        windows.append(current)
    return windows


def _slice_evidence_for_chapter(
    evidence_text: str, start_time: int, end_time: int, *, shared_end: bool = False
) -> str:
    """Use the nearest segment only when timestamps miss the chapter entirely."""
    stamps = list(_STAMP.finditer(evidence_text))
    if not stamps:
        return evidence_text
    selected = []
    nearest = None
    distance = 21
    for i, match in enumerate(stamps):
        start = parse_time_str_to_seconds(match[1])
        end = parse_time_str_to_seconds(match[2]) if match[2] else start
        stop = stamps[i + 1].start() if i + 1 < len(stamps) else len(evidence_text)
        segment = evidence_text[match.start():stop]
        # A point caption on a shared boundary belongs to the next chapter.
        # Keep a ranged segment in both chapters if it spans the transition.
        if (start >= start_time or end > start_time) and (
            start < end_time or (start == end_time and not shared_end)
        ):
            selected.append(segment)
        gap = max(start_time - end, start - end_time, 0)
        if gap < distance:
            distance, nearest = gap, segment
    if selected:
        return "".join(selected)
    if nearest is not None:
        return nearest
    raise ValueError(f"No supporting evidence near {start_time}s. Check the chapter timestamps.")


def _covered_topics(chapters: List[Chapter]) -> str:
    """Bound the cost of context, including when resuming a saved lecture."""
    titles = []
    for chapter in reversed(chapters):
        for concept in reversed(chapter.concepts):
            title = " ".join(concept.title.split())[:60]
            if title and title not in titles:
                titles.append(title)
                if len(titles) == 6:
                    break
        if len(titles) == 6:
            break
    return json.dumps(titles[::-1], ensure_ascii=False) if titles else ""


def _trim_repeated_prose(concept: Concept) -> None:
    # Preserve casing, numbers, code, diagrams, timestamps and source attribution.
    def normalized(text):
        return " ".join(text.split()).rstrip(".")

    seen = set()
    kept = []
    summary = normalized(concept.summary or "")
    for block in concept.blocks:
        if block.type in {"paragraph", "definition", "intuition"} and block.content and not (
            block.items or block.rows or block.headers or block.flow
        ):
            text = normalized(block.content)
            if summary and summary == text:
                concept.summary = None
            key = (text, block.title, block.sourceType, block.startTime, block.endTime)
            if text and key in seen:
                continue
            seen.add(key)
        kept.append(block)
    concept.blocks = kept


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


def _build_or_restore_outline(
    windows: List[str],
    evidence_text: str,
    source: SourceMetadata,
    outline_prompt: str,
    checkpoint: dict,
    save_plan: Optional[Callable[[dict], None]],
    job_id: Optional[str],
    is_cancelled: Optional[Callable[[], bool]],
) -> tuple[LectureOutlineResponse, List[int], List[Chapter]]:
    bounds = (source.rangeStart, source.rangeEnd, source.durationSeconds)
    fingerprint = hashlib.sha256(f"v6{bounds}{outline_prompt}{evidence_text}".encode()).hexdigest()
    if checkpoint.get("fingerprint") == fingerprint:
        outline = LectureOutlineResponse.model_validate(checkpoint["outline"])
        sources = checkpoint["sources"]
        completed = [Chapter.model_validate(c) for c in checkpoint.get("chapters", [])]
        return outline, sources, completed

    outline: Optional[LectureOutlineResponse] = None
    sources: List[int] = []
    for index, window in enumerate(windows):
        if is_cancelled and is_cancelled():
            raise RuntimeError("Generation cancelled")
        part = _invoke_structured_json(
            system_prompt=outline_prompt,
            user_prompt=render_prompt("outline", "evidence", title=source.title or "Unknown", window=window),
            schema_cls=LectureOutlineResponse,
            step_name=f"Chapter Outline {index + 1}/{len(windows)}",
            light=True,
            job_id=job_id,
        )
        if not part.chapters:
            if len(window.strip()) < 40:
                raise ValueError(f"No chapters identified for excerpt {index + 1}.")
            logger.warning(
                "Outline returned empty chapters for excerpt %d/%d; retrying with stronger model.",
                index + 1,
                len(windows),
            )
            retry_note = (
                "\n\nIMPORTANT: Your previous response returned an empty chapters array. "
                "Return at least 1 chapter covering this non-empty lecture excerpt. "
                "If it is one continuous topic or has coarse timestamps, emit 1 single chapter spanning its timestamps."
            )
            part = _invoke_structured_json(
                system_prompt=outline_prompt + retry_note,
                user_prompt=render_prompt("outline", "evidence", title=source.title or "Unknown", window=window),
                schema_cls=LectureOutlineResponse,
                step_name=f"Chapter Outline Retry {index + 1}/{len(windows)}",
                light=False,
                job_id=job_id,
            )
        if not part.chapters:
            stamps = list(_STAMP.finditer(window))
            win_start = parse_time_str_to_seconds(stamps[0][1]) if stamps else source.rangeStart
            win_end = (
                parse_time_str_to_seconds(stamps[-1][2] or stamps[-1][1])
                if stamps
                else (source.rangeEnd or source.durationSeconds or win_start + 600)
            )
            if win_end <= win_start:
                win_end = max(source.rangeEnd or source.durationSeconds or 0, win_start + 60)
            fallback_title = part.title or source.title or f"Lecture Part {index + 1}"
            logger.warning(
                "Synthesizing single fallback chapter for excerpt %d/%d (%ss-%ss).",
                index + 1,
                len(windows),
                win_start,
                win_end,
            )
            part = part.model_copy(
                update={
                    "chapters": [
                        ChapterOutlineItem(
                            id=f"chapter-{len(sources) + 1}",
                            title=fallback_title[:120],
                            startTime=win_start,
                            endTime=win_end,
                            topicSummary="Full lecture excerpt covered continuously.",
                        )
                    ]
                }
            )
        if outline is None:
            outline = part.model_copy(update={"chapters": []})
        limit = source.rangeEnd or source.durationSeconds
        if source.ingestionMethod == "youtube_transcript":
            stamps = list(_STAMP.finditer(window))
            if stamps:
                caption_limit = parse_time_str_to_seconds(stamps[-1][1]) + 1
                limit = min(limit, caption_limit) if limit else caption_limit
        for item in sorted(part.chapters, key=lambda entry: entry.startTime):
            item.startTime = max(source.rangeStart, item.startTime)
            if limit:
                item.endTime = min(limit, item.endTime)
            if item.startTime >= item.endTime:
                continue
            if len(windows) > 1:
                item = item.model_copy(update={"id": f"chapter-{len(sources) + 1}"})
            outline.chapters.append(item)
            sources.append(index)

    if not outline or not outline.chapters:
        raise ValueError("No chapters match the verified lecture timeline. Try captions or upload the lecture.")
    if save_plan:
        save_plan({"fingerprint": fingerprint, "outline": outline.model_dump(), "sources": sources})
    return outline, sources, []


def _prepare_bilingual(payload: BilingualPayload, job_id: Optional[str]) -> None:
    """Recover missing prose in a single text-only batch without replaying video."""
    missing = []
    for concept in payload.concepts:
        intuition = clean_prose(concept.hinglishExplanation)
        english = clean_prose(concept.englishExplanation)
        texts = [clean_prose(concept.summary)]
        for block in concept.blocks:
            if block.type not in {"diagram", "code", "formula", "heading", "source_reference"}:
                texts.append(clean_prose(block.content))
                texts.extend(block.items or [])
                texts.extend(cell for row in block.rows or [] for cell in row)
            if block.type == "diagram" and block.flow:
                try:
                    block.flow.layers()
                    texts.extend(block.flow.steps)
                except ValueError:
                    pass

        existing = {text.strip() for text in texts if text and text.strip() and text.strip() != intuition}
        if english and english != intuition and english not in existing:
            concept.blocks.insert(0, ContentBlock(type="paragraph", title="English explanation",
                                                  content=english, sourceType="ai_explanation"))
        elif not existing:
            missing.append(concept)
        if intuition:
            concept.blocks.insert(0, ContentBlock(type="intuition", title="Hinglish intuition",
                                                  content=intuition, sourceType="ai_explanation"))

    if not missing:
        return
    try:
        repair = _invoke_structured_json(
            system_prompt=render_prompt("chapter", "translation"),
            user_prompt=json.dumps([c.hinglishExplanation for c in missing], ensure_ascii=False),
            schema_cls=EnglishRepair, light=True, step_name="English translation", job_id=job_id,
        )
        if len(repair.explanations) != len(missing):
            raise ValueError("Translation count mismatch")
        translations = [clean_prose(text) for text in repair.explanations]
    except Exception:
        logger.warning("English translation unavailable. Keeping the original concept material.")
        translations = [None] * len(missing)
    for concept, text in zip(missing, translations):
        if text and text != concept.hinglishExplanation:
            concept.blocks.insert(1, ContentBlock(type="paragraph", title="English explanation",
                                                  content=text, sourceType="ai_explanation"))
        else:
            concept.blocks.append(ContentBlock(type="warning", title="Translation unavailable",
                                               content="Only the Hinglish explanation is available for this concept.",
                                               sourceType="ai_explanation"))


def _prepare_visuals(payload: ChapterGenerationPayload, language: str, *, allow_repair: bool = True) -> None:
    """Prefer inline flows. Allow one small repair call per chapter."""
    attempted = not allow_repair
    for concept in payload.concepts:
        concept.summary = clean_prose(concept.summary)
        kept = []
        requested = False
        for block in concept.blocks:
            if block.type not in {"diagram", "code", "formula"} and block.content:
                block.content = clean_prose(block.content)
                if not block.content and not block.items and not block.rows:
                    continue
            if block.type == "diagram":
                requested = True
                if block.flow:
                    try:
                        block.flow.layers()
                    except ValueError:
                        block.flow = None
                if not block.flow and not mermaid_source(block.content):
                    continue
            kept.append(block)
        concept.blocks = kept
        if attempted or not kept or any(b.type == "diagram" for b in kept):
            continue
        process = re.search(r"\b(architecture|pipeline|workflow|data flow|request flow|handshake|eviction|cache hit|cache miss|life cycle)\b",
                            concept.title, re.I)
        if requested or process or any(b.type == "step_list" and len(b.items or []) >= 3 for b in kept):
            attempted = True
            try:
                flow = generate_concept_flow(concept.model_dump(exclude_none=True), language)
                kept.append(ContentBlock(type="diagram", diagramType="flow", flow=flow,
                                         title=concept.title, sourceType="ai_explanation"))
            except Exception:
                logger.warning("No valid automatic flow for this chapter")


def _bound_chapter(chapter: Chapter) -> Chapter:
    lo, hi = chapter.startTime, chapter.endTime
    questions = list(chapter.practiceQuestions)
    for concept in chapter.concepts:
        questions.extend(concept.activeRecall)
        for ref in concept.sourceReferences:
            if not lo <= ref.startTime < hi:
                ref.startTime, ref.endTime = lo, hi
            else:
                ref.endTime = max(ref.startTime, min(hi, ref.endTime))
        for block in concept.blocks:
            if block.startTime is not None and not lo <= block.startTime < hi:
                block.startTime = block.endTime = None
            elif block.endTime is not None:
                block.endTime = max(block.startTime or lo, min(block.endTime, hi))
    for question in questions:
        if question.timestamp is None or not lo <= question.timestamp < hi:
            question.timestamp = lo
    return chapter


def _normalize_chapter(
    ch_item: ChapterOutlineItem,
    ch_id: str,
    payload: ChapterGenerationPayload,
    existing_chapters: List[Chapter],
    multi_window: bool,
) -> Chapter:
    """Ensure concept, revision, and question IDs are unique and flow diagrams are valid."""
    seen_concept_ids = {prev.id for chapter in existing_chapters for prev in chapter.concepts}
    for c_idx, concept in enumerate(payload.concepts):
        _trim_repeated_prose(concept)
        for block in concept.blocks:
            if block.type != "diagram":
                block.flow = None
            elif block.flow:
                try:
                    block.flow.layers()
                except ValueError:
                    block.flow = None  # Preserve the rest of the chapter if the generated flow is invalid.
        if not concept.id or multi_window or concept.id in seen_concept_ids:
            concept.id = f"{ch_id}-concept-{c_idx + 1}"
        seen_concept_ids.add(concept.id)
        if not concept.sourceReferences:
            concept.sourceReferences = [SourceReference(startTime=ch_item.startTime, endTime=ch_item.endTime)]

    for r_idx, rev in enumerate(payload.revision):
        if not rev.id or multi_window:
            rev.id = f"{ch_id}-rev-{r_idx + 1}"
        rev.chapterId = ch_id

    for q_idx, q in enumerate(payload.practiceQuestions):
        if not q.id or multi_window:
            q.id = f"{ch_id}-q-{q_idx + 1}"
        if q.timestamp is None:
            q.timestamp = ch_item.startTime

    return Chapter(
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


def _aggregate_study_artifacts(chapters: List[Chapter]) -> tuple[List[RevisionItem], List[PracticeQuestion]]:
    """Aggregate revision items and practice bank directly from chapters (no extra AI call)."""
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
    return revision_summary, practice_bank


@traceable(name="generate_structured_lecture", run_type="chain")
def generate_structured_lecture(
    evidence_text: str,
    language: str = "english",
    note_style: str = "detailed",
    source_meta: Optional[SourceMetadata] = None,
    subject_hint: Optional[str] = None,
    job_id: Optional[str] = None,
    checkpoint: Optional[dict] = None,
    save_plan: Optional[Callable[[dict], None]] = None,
    on_outline_ready: Optional[Callable[[LectureOutlineResponse], None]] = None,
    on_chapter_ready: Optional[Callable[[Chapter, int, int], None]] = None,
    is_cancelled: Optional[Callable[[], bool]] = None,
) -> LectureDocument:
    """Run the chapter graph with the same callbacks for web and CLI callers."""
    from core.graphs.chapters import ChapterRun, chapter_graph

    run = ChapterRun(
        evidence_text=evidence_text, source=source_meta or SourceMetadata(),
        language=language, note_style=note_style, subject_hint=subject_hint,
        job_id=job_id, checkpoint=checkpoint or {}, save_plan=save_plan,
        on_outline_ready=on_outline_ready, on_chapter_ready=on_chapter_ready,
        is_cancelled=is_cancelled,
    )
    # Each iteration advances exactly one chapter. Allow long playlists/lectures.
    chapter_graph.invoke({"index": 0}, context=run, config={"recursion_limit": 10000})
    if run.document is None:
        raise RuntimeError("Generation cancelled")
    return run.document


__all__ = [
    "generate_concept_flow",
    "generate_structured_lecture",
    "render_lecture_document_to_markdown",
    "parse_time_str_to_seconds",
]
