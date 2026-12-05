"""Terminal CLI pipeline for NotesGen AI 2.0 (server-managed credentials)."""

from __future__ import annotations

import uuid

from dotenv import load_dotenv

from core.audio_processor import process_uploaded_media
from core.config import get_settings
from core.gemini_video import analyze_youtube_video_with_gemini, format_video_evidence_as_transcript
from core.guardrail import check_video_educational
from core.notes_generator import generate_structured_lecture, render_lecture_document_to_markdown
from core.schemas import SourceMetadata
from core.transcriber import transcribe_all
from core.youtube_helper import get_youtube_transcript_with_timestamps, normalize_youtube_url
from rag.isolated_engine import build_isolated_vector_store, query_isolated_rag

load_dotenv()


def run_pipeline(source: str, language: str = "english", style: str = "detailed"):
    settings = get_settings()
    print("\nStarting NotesGen AI 2.0...")

    evidence_text = None
    source_meta = SourceMetadata()
    gemini_edu = None
    gemini_reason = None

    if source.startswith(("http://", "https://")):
        norm = normalize_youtube_url(source)
        source_meta.url = norm.canonical_url
        source_meta.videoId = norm.video_id

        if settings.has_gemini():
            try:
                print("Analyzing YouTube lecture with Gemini Video Understanding...")
                extracted = analyze_youtube_video_with_gemini(norm.canonical_url)
                evidence_text = format_video_evidence_as_transcript(extracted)
                source_meta.title = extracted.videoTitle
                source_meta.ingestionMethod = "gemini_video"
                gemini_edu = extracted.isEducational
                gemini_reason = extracted.educationalReason
            except Exception as err:
                print(f"Gemini fallback triggered ({err}). Checking authorized transcript...")

        if not evidence_text:
            evidence_text = get_youtube_transcript_with_timestamps(norm.canonical_url)
            source_meta.ingestionMethod = "youtube_transcript"
    else:
        chunks = process_uploaded_media(source)
        evidence_text = transcribe_all(chunks, language=language, auto_cleanup=True)
        source_meta.type = "upload"
        source_meta.title = source
        source_meta.ingestionMethod = "groq_whisper"

    if not evidence_text:
        print("Could not extract lecture evidence or transcript from source.")
        return None

    is_edu, guardrail_msg = check_video_educational(
        evidence_text,
        title=source_meta.title or source,
        gemini_is_educational=gemini_edu,
        gemini_reason=gemini_reason,
    )
    if not is_edu:
        print(f"\nGuardrail Block: {guardrail_msg}")
        return None

    doc = generate_structured_lecture(
        evidence_text=evidence_text,
        language=language,
        note_style=style,
        source_meta=source_meta,
    )
    markdown = render_lecture_document_to_markdown(doc)
    chat_id = f"cli_{uuid.uuid4().hex[:8]}"
    build_isolated_vector_store(chat_id, evidence_text, structured_doc=doc)

    return {
        "chat_id": chat_id,
        "title": doc.title,
        "transcript": evidence_text,
        "notes": markdown,
        "structured_notes": doc.model_dump(),
        "language": language,
    }


if __name__ == "__main__":
    src = input("\nEnter YouTube URL or local audio/video path: ").strip()
    if not src:
        print("Error: No source provided.")
        raise SystemExit(1)

    lang = input("Language (hinglish / english) [default: english]: ").strip().lower() or "english"
    st_mode = input("Notes Style (detailed / cheatsheet) [default: detailed]: ").strip().lower() or "detailed"

    res = run_pipeline(src, lang, st_mode)
    if not res:
        raise SystemExit(1)

    print(f"\nTitle: {res['title']}\n")
    print(res["notes"])
    history = []
    while True:
        q = input("\nYou: ").strip()
        if q.lower() in {"exit", "quit", "q"}:
            break
        if not q:
            continue
        ans = query_isolated_rag(res["chat_id"], q, res["title"], res["language"], history)
        history.append({"role": "user", "content": q})
        history.append({"role": "assistant", "content": ans})
        print(f"\nNotesGen: {ans}")
