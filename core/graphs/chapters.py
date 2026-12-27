"""Plan once, process each unfinished chapter, then assemble study materials."""

import json
import time
from dataclasses import dataclass, field
from typing import Callable, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.runtime import Runtime

from core.ai import notes_generator as notes
from core.ai.live_notes import RepetitiveOutput
from core.ai.quality import compact_points, QualityRepair, apply_repairs, inspect_chapter
from core.ai.prompts import (
    build_chapter_notes_prompt, build_outline_prompt, detect_subject_template, is_cheatsheet, render_prompt,
)
from core.ai.note_schemas import (
    BilingualPayload, Chapter, ChapterGenerationPayload, LectureDocument,
    LectureOutlineResponse, SourceMetadata,
)


class ChapterState(TypedDict, total=False):
    index: int
    total: int
    bilingual_mode: bool
    retry_stream: bool
    needs_repair: bool


@dataclass
class ChapterRun:
    """Per-invocation data. Keep transcripts and callbacks out of graph traces."""
    evidence_text: str
    source: SourceMetadata
    language: str
    note_style: str
    subject_hint: str | None
    job_id: str | None
    checkpoint: dict
    save_plan: Callable | None
    on_outline_ready: Callable | None
    on_chapter_ready: Callable | None
    is_cancelled: Callable | None
    windows: list[str] = field(init=False)
    outline: LectureOutlineResponse = field(init=False)
    sources: list[int] = field(init=False)
    template: str = field(init=False)
    chapters: list[Chapter] = field(default_factory=list)
    payload: ChapterGenerationPayload | None = None
    document: LectureDocument | None = None
    evidence_slice: str = ""
    issues: dict = field(default_factory=dict)

    def check_cancelled(self):
        if self.is_cancelled and self.is_cancelled():
            raise RuntimeError("Generation cancelled")


def plan(state: ChapterState, runtime: Runtime[ChapterRun]):
    run = runtime.context
    source, evidence_text = run.source, run.evidence_text
    language, subject_hint = run.language, run.subject_hint
    outline_prompt = build_outline_prompt(language=language, subject_hint=subject_hint)

    if source.rangeEnd or source.durationSeconds:
        outline_prompt += "\n" + render_prompt(
            "outline", "bounds", start=source.rangeStart, end=source.rangeEnd or source.durationSeconds
        )
    windows = notes._evidence_windows(evidence_text)
    if not windows:
        raise ValueError("No lecture evidence available.")

    outline, sources, completed = notes._build_or_restore_outline(
        windows=windows,
        evidence_text=evidence_text,
        source=source,
        outline_prompt=outline_prompt,
        checkpoint=run.checkpoint,
        save_plan=run.save_plan,
        job_id=run.job_id,
        is_cancelled=run.is_cancelled,
    )
    if source.title and outline.title in {"Lecture Study Notes", "Untitled", ""}:
        outline.title = source.title

    run.template = outline.detectedTemplate
    if run.template == "general_theory":
        run.template = detect_subject_template(f"{subject_hint or ''} {outline.subject} {outline.title}")

    if run.on_outline_ready:
        run.on_outline_ready(outline)

    run.windows, run.outline, run.sources = windows, outline, sources
    run.chapters = completed
    if run.on_chapter_ready:
        for index, chapter in enumerate(completed, 1):
            run.on_chapter_ready(chapter, index, len(outline.chapters))
    return {"index": len(completed), "total": len(outline.chapters), "bilingual_mode": language == "bilingual"}


def next_chapter(state: ChapterState, runtime: Runtime[ChapterRun]):
    run = runtime.context
    run.check_cancelled()
    return "draft" if state["index"] < state["total"] else "study"


def draft(state: ChapterState, runtime: Runtime[ChapterRun]):
    run, idx = runtime.context, state["index"]
    run.check_cancelled()
    outline_chapters = run.outline.chapters
    ch_item, total_chapters = outline_chapters[idx], len(outline_chapters)
    windows, sources, chapters = run.windows, run.sources, run.chapters
    language, job_id = run.language, run.job_id
    ch_id = ch_item.id or f"chapter-{idx + 1}"
    shared_end = (
        idx + 1 < len(outline_chapters) and sources[idx] == sources[idx + 1]
        and outline_chapters[idx + 1].startTime == ch_item.endTime
    )
    slice_text = notes._slice_evidence_for_chapter(
        windows[sources[idx]], ch_item.startTime, ch_item.endTime, shared_end=shared_end
    )
    run.evidence_slice = slice_text
    covered = notes._covered_topics(chapters)
    context = render_prompt("chapter", "covered", titles=covered) + "\n" if covered else ""
    ch_prompt = build_chapter_notes_prompt(
        chapter_title=ch_item.title,
        start_time=ch_item.startTime,
        end_time=ch_item.endTime,
        language=language,
        template=run.template,
        note_style=run.note_style,
    )

    if state.get("retry_stream"):
        ch_prompt += "\n" + render_prompt("quality", "retry")
    try:
        payload = notes._invoke_structured_json(
            system_prompt=ch_prompt,
            user_prompt=render_prompt(
                "chapter", "evidence", context=context, topic=ch_item.topicSummary, evidence=slice_text,
            ),
            schema_cls=BilingualPayload if language == "bilingual" else ChapterGenerationPayload,
            draft_title=ch_item.title,
            step_name=f"Chapter {idx + 1}/{total_chapters}",
            light=False,
            job_id=job_id,
            temperature=0.45 if state.get("retry_stream") else 0.15,
        )
    except RepetitiveOutput:
        if state.get("retry_stream"):
            raise
        return {"retry_stream": True}
    except Exception as ch_err:
        notes.logger.error("Chapter %s generation failed (%s); preserving completed chapters.", ch_id, ch_err)
        raise
    finally:
        notes.clear_draft(job_id)

    run.payload = payload
    return {"retry_stream": False}


def after_draft(state: ChapterState):
    if state["retry_stream"]:
        return "draft"
    return "bilingual" if state["bilingual_mode"] else "review"


def bilingual(state: ChapterState, runtime: Runtime[ChapterRun]):
    run = runtime.context
    run.check_cancelled()
    notes._prepare_bilingual(run.payload, run.job_id)
    return {}


def review(state: ChapterState, runtime: Runtime[ChapterRun]):
    run = runtime.context
    run.check_cancelled()
    quick = is_cheatsheet(run.note_style)
    if quick:
        for concept in run.payload.concepts:
            concept.blocks = [b for b in concept.blocks if b.type not in {"diagram", "code"}]
    run.issues = inspect_chapter(run.payload, run.evidence_slice, quick=quick)
    return {"needs_repair": bool(run.issues)}


def repair(state: ChapterState, runtime: Runtime[ChapterRun]):
    run = runtime.context
    run.check_cancelled()
    result = None
    try:
        result = notes._invoke_structured_json(
            system_prompt=render_prompt(
                "quality", "repair", language="English" if run.language == "bilingual" else run.language,
                visuals=render_prompt("diagrams", "selection") if any(
                    issue["type"] == "diagram" for issue in run.issues.values()
                ) else "",
            ),
            user_prompt=json.dumps({"evidence": run.evidence_slice, "flagged": run.issues}, ensure_ascii=False),
            schema_cls=QualityRepair, light=True, job_id=run.job_id, step_name="Chapter quality repair",
        )
    except Exception:
        notes.logger.warning("Repair unavailable. Keeping validated chapter content.")
    run.check_cancelled()
    apply_repairs(run.payload, run.issues, result, run.evidence_slice)
    return {"needs_repair": False}


def visuals(state: ChapterState, runtime: Runtime[ChapterRun]):
    run = runtime.context
    run.check_cancelled()
    if is_cheatsheet(run.note_style):
        compact_points(run.payload)
        return {}
    repaired_diagram = any(issue["type"] == "diagram" for issue in run.issues.values())
    notes._prepare_visuals(run.payload, run.language, allow_repair=not repaired_diagram)
    return {}


def checkpoint(state: ChapterState, runtime: Runtime[ChapterRun]):
    run, idx = runtime.context, state["index"]
    run.check_cancelled()
    payload = run.payload
    if not payload.concepts or any(not c.blocks for c in payload.concepts):
        raise ValueError(f"Missing concept content in chapter {idx + 1}.")
    item = run.outline.chapters[idx]
    chapter = notes._normalize_chapter(
        item, item.id or f"chapter-{idx + 1}", payload, run.chapters, len(run.windows) > 1
    )
    run.chapters.append(notes._bound_chapter(chapter))
    run.payload = None
    total = len(run.outline.chapters)
    if run.on_chapter_ready:
        run.on_chapter_ready(chapter, idx + 1, total)
    if idx + 1 < total:
        time.sleep(0.35)
    return {"index": idx + 1}


def study(state: ChapterState, runtime: Runtime[ChapterRun]):
    run = runtime.context
    chapters, outline = run.chapters, run.outline
    outline_chapters = outline.chapters
    revision_summary, practice_bank = notes._aggregate_study_artifacts(chapters)
    coverage = notes._compute_coverage_report(chapters, outline_chapters)

    run.document = LectureDocument(
        schemaVersion=2,
        title=outline.title,
        subject=run.subject_hint or outline.subject or "General",
        detectedTemplate=run.template,
        language=run.language,
        source=run.source,
        chapters=chapters,
        revisionSummary=revision_summary,
        practiceBank=practice_bank,
        evidenceTranscript=run.evidence_text,
        coverage=coverage,
    )
    return {}


def _compile():
    graph = StateGraph(ChapterState, context_schema=ChapterRun)
    for node in (plan, draft, bilingual, review, repair, visuals, checkpoint, study):
        graph.add_node(node)
    graph.add_edge(START, "plan")
    for node in ("plan", "checkpoint"):
        graph.add_conditional_edges(node, next_chapter, ["draft", "study"])
    graph.add_conditional_edges("draft", after_draft, ["draft", "bilingual", "review"])
    graph.add_edge("bilingual", "review")
    graph.add_conditional_edges("review", lambda s: s["needs_repair"], {True: "repair", False: "visuals"})
    graph.add_edge("repair", "visuals")
    graph.add_edge("visuals", "checkpoint")
    graph.add_edge("study", END)
    return graph.compile(name="chapter_generation")


chapter_graph = _compile()
