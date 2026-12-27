"""Route a lecture through extraction, generation, evaluation and publication."""

import json

from langgraph.graph import END, START, StateGraph
from langgraph.runtime import Runtime

from core.ai.notes_generator import generate_structured_lecture
from core.ai.note_schemas import LectureDocument
from core.config import get_settings
from core.graphs import sources
from core.graphs.sources import LectureRun, LectureState
from core.jobs import manager as jobs
from core.jobs.cache import set_cached_payload


def select_source(state: LectureState, runtime: Runtime[LectureRun]):
    if state["source_type"] == "upload":
        return "upload"  # Its finally block also cleans up cancelled uploads.
    return END if runtime.context.cancelled() else "metadata"


def select_evidence(state: LectureState, runtime: Runtime[LectureRun]):
    run = runtime.context
    if run.cancelled():
        return END
    if state.get("cache_hit"):
        return "evaluate"
    if state.get("evidence_ready"):
        return "guardrail"
    index = state["attempt"]
    if index >= len(run.attempts):
        return "unavailable"
    return "captions" if run.attempts[index] is None else "video"


def after_guardrail(state: LectureState, runtime: Runtime[LectureRun]):
    if runtime.context.cancelled():
        return END
    return "generate" if state["approved"] else "reject"


def reject(state: LectureState, runtime: Runtime[LectureRun]):
    raise ValueError(runtime.context.reason or "This source is not an educational lecture.")


def generate(state: LectureState, runtime: Runtime[LectureRun]):
    run = runtime.context
    job, job_id = run.job, run.job_id
    run.progress(status="IDENTIFYING_CHAPTERS", current_step="Identifying subject and topic chapters")
    subject = job.get("subject_hint") or run.subject
    partial = []

    def outline_ready(outline):
        count = len(outline.chapters)
        run.progress(
            status="GENERATING_NOTES", current_step=f"Identified {count} chapters. Generating notes...",
            total_chapters=count, completed_chapters=job["completed_chapters"],
            metadata={**run.metadata, "ingestion_method": run.source.ingestionMethod,
                      "title": outline.title, "subject": subject or outline.subject},
        )

    def chapter_ready(chapter, done, total):
        partial.append(chapter.model_dump())
        # A restart must not overwrite a longer saved prefix while replaying it.
        if done < job["completed_chapters"]:
            return
        run.progress(
            status="GENERATING_NOTES", total_chapters=total, completed_chapters=done,
            current_step=f"Generating chapter {done + 1} of {total}" if done < total else "All chapters drafted",
            partial_result={"chapters": partial},
        )

    run.document = generate_structured_lecture(
        evidence_text=run.evidence, language=job["language"], note_style=job["note_style"],
        source_meta=run.source, subject_hint=subject, job_id=job_id,
        checkpoint=jobs._resume_plan(job) if job_id else None,
        save_plan=(lambda plan: jobs._save_checkpoint(job_id, plan=json.dumps(plan))) if job_id else None,
        on_outline_ready=outline_ready if job_id else None,
        on_chapter_ready=chapter_ready if job_id else None,
        is_cancelled=run.cancelled,
    )
    return {}


def evaluate(state: LectureState, runtime: Runtime[LectureRun]):
    run = runtime.context
    if run.cancelled():
        return {}
    run.progress(status="VALIDATING_OUTPUT", current_step="Checking note accuracy and structure")
    run.report = jobs._validate_document(run.document)
    return {}


def publish(state: LectureState, runtime: Runtime[LectureRun]):
    run = runtime.context
    if not run.job_id or run.cancelled():
        return {}
    doc, job = run.document, run.job
    settings = get_settings()
    if state.get("cache_hit"):
        usage = {"action": "generation_cache_hit", "provider": "cache", "model": "cache"}
    else:
        incomplete = doc.language == "bilingual" and any(
            b.type == "warning" and b.title == "Translation unavailable"
            for ch in doc.chapters for c in ch.concepts for b in c.blocks
        )
        if run.notes_key and not incomplete:
            set_cached_payload(run.notes_key, "notes", run.source.videoId, doc.model_dump(), ttl_days=14)
        usage = {"provider": run.source.ingestionMethod, "model": settings.groq_model}
        if state["source_type"] != "upload":
            usage["duration"] = run.source.durationSeconds or 0
            if settings.has_gemini():
                usage["model"] = settings.gemini_model

    run.progress(status="BUILDING_RAG_INDEX", current_step="Preparing study workspace and doubt tutor")
    if not run.cancelled():
        jobs._save_completed_lecture(
            job["user_id"], doc, job["note_style"], job.get("folder_id"), run.report, run.job_id, usage
        )
    return {}


def _compile():
    graph = StateGraph(LectureState, context_schema=LectureRun)
    for node in (sources.metadata, sources.lookup, sources.video, sources.captions, sources.upload,
                 sources.unavailable, sources.guardrail, reject, generate, evaluate, publish):
        graph.add_node(node)
    graph.add_conditional_edges(START, select_source, ["upload", "metadata", END])
    graph.add_edge("metadata", "lookup")
    graph.add_conditional_edges("lookup", select_evidence, ["video", "captions", "guardrail", "evaluate", END])
    graph.add_conditional_edges("upload", select_evidence, ["guardrail", END])
    graph.add_conditional_edges("video", select_evidence, ["video", "captions", "guardrail", "unavailable", END])
    graph.add_conditional_edges("captions", select_evidence, ["video", "guardrail", "unavailable", END])
    graph.add_conditional_edges("guardrail", after_guardrail, ["generate", "reject", END])
    graph.add_edge("generate", "evaluate")
    graph.add_edge("evaluate", "publish")
    graph.add_edge("publish", END)
    return graph.compile(name="lecture")


lecture_graph = _compile()


def run_lecture(job: dict) -> LectureDocument | None:
    run = LectureRun(job)
    lecture_graph.invoke({"source_type": job["source_type"]}, context=run)
    return run.document
