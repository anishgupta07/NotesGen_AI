"""Source nodes shared by the API worker and local CLI."""

import json
import logging
import os
from dataclasses import dataclass, field
from typing import TypedDict

from langgraph.runtime import Runtime

from core.ai.gemini_video import (
    GeminiVideoUnavailableError, analyze_youtube_video_with_gemini,
    format_video_evidence_as_transcript,
)
from core.ai.note_schemas import LectureDocument, SourceMetadata
from core.config import get_settings
from core.db import postgres_enabled
from core.jobs import manager as jobs
from core.jobs.cache import build_cache_key, get_cached_payload, set_cached_payload
from core.media.audio_processor import cleanup_audio_files, cleanup_upload, process_uploaded_media
from core.media.transcriber import transcribe_all
from core.media.youtube_helper import (
    fetch_video_oembed_metadata, filter_transcript_by_timeline,
    get_youtube_transcript_with_timestamps, parse_time_str_to_seconds,
)
from core.security.guardrail import check_video_educational

logger = logging.getLogger(__name__)


class LectureState(TypedDict, total=False):
    source_type: str
    cache_hit: bool
    evidence_ready: bool
    attempt: int
    approved: bool


@dataclass
class LectureRun:
    """One request's private data. Only web jobs have an ID and use persistent storage."""
    job: dict
    source: SourceMetadata = field(default_factory=SourceMetadata)
    metadata: dict = field(default_factory=dict)
    evidence: str = ""
    educational: bool | None = None
    reason: str | None = None
    subject: str | None = None
    notes_key: str = ""
    evidence_key: str = ""
    attempts: list[str | None] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    document: LectureDocument | None = None
    report: dict = field(default_factory=dict)

    @property
    def job_id(self):
        return self.job.get("id")

    def progress(self, **values):
        if self.job_id:
            jobs._update_job(self.job_id, **values)

    def cancelled(self):
        return bool(self.job_id and jobs._is_job_cancelled(self.job_id))

    def snapshot(self):
        return {
            "evidence_text": self.evidence, "ingestion_method": self.source.ingestionMethod,
            "title": self.source.title, "duration_seconds": self.source.durationSeconds,
            "timeline_version": 2, "is_educational": self.educational,
            "educational_reason": self.reason, "subject": self.subject,
        }


def metadata(state: LectureState, runtime: Runtime[LectureRun]):
    run = runtime.context
    job = run.job
    url, video_id = job["source_input"], job["normalized_video_id"]
    custom = job.get("timeline_mode") == "custom"
    start = job.get("start_time") if custom else None
    end = job.get("end_time") if custom else None
    lower = parse_time_str_to_seconds(start) if start else 0
    limit = get_settings().max_video_duration_minutes * 60
    if end and not 0 < parse_time_str_to_seconds(end) - lower <= limit:
        raise ValueError("Select a valid, shorter timeline range.")

    run.progress(status="VALIDATING", current_step="Validating YouTube video")
    key = build_cache_key("metadata", video_id)
    meta = get_cached_payload(key) if run.job_id and not job.get("force_regenerate") else None
    if not meta:
        meta = fetch_video_oembed_metadata(url) or {}
        if run.job_id and meta.get("duration_seconds") and meta.get("public") is not False:
            set_cached_payload(key, "metadata", video_id, meta, ttl_days=7)
    if meta.get("public") is False:
        raise ValueError("This YouTube video appears private, deleted, or unavailable. "
                         "Only public YouTube lectures are supported.")

    duration = meta.get("duration_seconds")
    upper = parse_time_str_to_seconds(end) if end else duration
    if duration and (lower >= duration or upper > duration):
        raise ValueError("The selected range exceeds the video duration.")
    if upper and upper - lower > limit:
        raise ValueError("Video exceeds the duration limit. Select a shorter timeline.")
    run.metadata = meta
    run.progress(metadata=meta or {"title": url})
    run.source = SourceMetadata(
        type=state["source_type"], videoId=video_id, url=url, title=meta.get("title"),
        channel=meta.get("channel"), durationSeconds=duration, rangeStart=lower, rangeEnd=upper,
        ingestionMethod="gemini_video",
    )
    run.notes_key = build_cache_key(
        "notes", video_id, timeline_start=start, timeline_end=end, language=job["language"],
        note_format=job["note_style"], subject_hint=job.get("subject_hint"),
    )
    run.evidence_key = build_cache_key("evidence", video_id, timeline_start=start, timeline_end=end)
    return {}


def lookup(state: LectureState, runtime: Runtime[LectureRun]):
    run = runtime.context
    job, duration = run.job, run.source.durationSeconds
    use_cache = run.job_id and not job.get("force_regenerate")
    if use_cache and not job["completed_chapters"]:
        cached = get_cached_payload(run.notes_key)
        if cached and cached.get("source", {}).get("durationSeconds") == duration:
            run.document = LectureDocument.model_validate(cached)
            if job.get("subject_hint"):
                run.document.subject = job["subject_hint"]
            return {"cache_hit": True}

    run.progress(status="ANALYZING_VIDEO", current_step="Checking lecture evidence")
    saved = jobs._checkpoint(run.job_id).get("transcript") if run.job_id else None
    data = json.loads(saved) if saved else None
    if not saved and use_cache:
        data = get_cached_payload(run.evidence_key)
    if (data and data.get("timeline_version") == 2 and data.get("duration_seconds") == duration
            and data.get("evidence_text")):
        run.evidence = data["evidence_text"]
        run.source.ingestionMethod = data.get("ingestion_method", "gemini_video")
        run.source.title = data.get("title") or run.source.title
        run.educational, run.reason = data.get("is_educational"), data.get("educational_reason")
        run.subject = data.get("subject")
        return {"evidence_ready": True}

    settings = get_settings()
    models = settings.get_gemini_model_candidates(light=False) if settings.has_gemini() else []
    # Preserve visual evidence. Try captions before spending tokens on a second model.
    run.attempts = [*models[:1], None, *models[1:]] if duration else [None]
    return {"attempt": 0}


def captions(state: LectureState, runtime: Runtime[LectureRun]):
    run = runtime.context
    source = run.source
    run.progress(current_step="Checking available YouTube captions")
    text = get_youtube_transcript_with_timestamps(source.url)
    if not text or not text.strip():
        return {"attempt": state["attempt"] + 1}
    if run.job.get("timeline_mode") == "custom":
        text = filter_transcript_by_timeline(text, run.job.get("start_time"), run.job.get("end_time"))
        if not text.strip():
            raise ValueError("No captions in the requested timeline. Select a different range.")
    if not source.durationSeconds:
        last = text.strip().splitlines()[-1].split("]", 1)[0]
        if parse_time_str_to_seconds(last) - source.rangeStart >= get_settings().max_video_duration_minutes * 60:
            raise ValueError("Captions exceed the duration limit. Select a shorter timeline.")
    run.evidence, source.ingestionMethod = text, "youtube_transcript"
    return {"evidence_ready": True}


def video(state: LectureState, runtime: Runtime[LectureRun]):
    run, index = runtime.context, state["attempt"]
    source = run.source
    model = run.attempts[index]
    run.progress(current_step="Retrying video analysis with fewer frames" if index
                 else "Analyzing video with Gemini multimodal AI")
    custom = run.job.get("timeline_mode") == "custom"
    end = run.job.get("end_time") if custom else None
    duration = source.durationSeconds
    try:
        extracted = analyze_youtube_video_with_gemini(
            canonical_url=source.url, start_time=run.job.get("start_time") if custom else None,
            end_time=end or f"{duration // 60}:{duration % 60:02d}",
            job_id=run.job_id, model_name=model, reduced_sampling=index > 0,
        )
    except GeminiVideoUnavailableError as exc:
        logger.info("Video analysis failed on %s: %s", model, exc)
        run.errors.append(str(exc))
        return {"attempt": index + 1}

    lower, upper = source.rangeStart, source.rangeEnd
    extracted.segments = [
        seg.model_copy(update={"startTime": max(lower, seg.startTime), "endTime": min(upper, seg.endTime)})
        for seg in extracted.segments if max(lower, seg.startTime) < min(upper, seg.endTime)
    ]
    run.evidence = format_video_evidence_as_transcript(extracted)
    if not run.evidence:
        run.errors.append("Gemini returned no lecture content.")
        return {"attempt": index + 1}
    source.title = extracted.videoTitle or source.title
    run.educational, run.reason = extracted.isEducational, extracted.educationalReason
    run.subject = extracted.detectedSubject
    return {"evidence_ready": True}


def unavailable(state: LectureState, runtime: Runtime[LectureRun]):
    run = runtime.context
    if not run.source.durationSeconds:
        raise ValueError("Cannot verify YouTube runtime or retrieve captions. "
                         "Configure YOUTUBE_DATA_API_KEY or upload the lecture.")
    reason = run.errors[0] if run.errors else "Direct video analysis is not configured."
    raise ValueError(f"{reason} YouTube captions could not be retrieved. "
                     "You can also upload an authorized audio or video file.")


def upload(state: LectureState, runtime: Runtime[LectureRun]):
    run = runtime.context
    name = run.job["source_input"]
    run.progress(status="VALIDATING", current_step="Validating uploaded media file")
    run.source = SourceMetadata(type="upload", title=name, ingestionMethod="groq_whisper")
    run.progress(status="ANALYZING_VIDEO", current_step="Transcribing uploaded audio via Groq Whisper")
    saved = jobs._checkpoint(run.job_id) if run.job_id else {}
    path = saved.get("upload_path") if run.job_id else name
    chunks = []
    try:
        if run.cancelled():
            return {}
        run.evidence = saved.get("transcript")
        if not run.evidence:
            if run.job_id and postgres_enabled():
                path = jobs._restore_upload(run.job_id, name)
            if not path or not os.path.isfile(path):
                raise ValueError("Original upload unavailable. Please upload it again.")
            chunks = process_uploaded_media(path)
            run.evidence = transcribe_all(chunks, language=run.job["language"], auto_cleanup=True)
            if run.job_id and not run.cancelled():
                jobs._save_checkpoint(run.job_id, transcript=run.evidence)
        if not run.evidence or not run.evidence.strip():
            raise ValueError("Could not extract spoken speech from the uploaded media file.")
    finally:
        cleanup_audio_files(chunks)
        if run.job_id and path:
            cleanup_upload(path)
    return {"evidence_ready": True}


def guardrail(state: LectureState, runtime: Runtime[LectureRun]):
    run = runtime.context
    run.progress(status="CHECKING_EDUCATIONAL_CONTENT", current_step="Checking educational content")
    approved, reason = check_video_educational(
        run.evidence, title=run.source.title or run.source.url,
        gemini_is_educational=run.educational, gemini_reason=run.reason,
    )
    if not approved:
        run.reason = reason
    elif run.job_id and state["source_type"] != "upload" and not run.cancelled():
        snapshot = run.snapshot()
        if run.attempts:
            set_cached_payload(run.evidence_key, "evidence", run.source.videoId, snapshot, ttl_days=14)
        jobs._save_checkpoint(run.job_id, transcript=json.dumps(snapshot))
    return {"approved": approved}
