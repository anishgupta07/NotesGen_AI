"""Terminal CLI pipeline for NotesGen AI 2.0 (server-managed credentials)."""

from __future__ import annotations

import uuid

from core.ai.note_schemas import render_lecture_document_to_markdown
from core.graphs.lecture import run_lecture
from core.media.youtube_helper import normalize_youtube_url
from core.rag.isolated_engine import build_isolated_vector_store, query_isolated_rag


def run_pipeline(source: str, language: str = "english", style: str = "detailed"):
    job = {"source_input": source, "source_type": "upload", "language": language, "note_style": style}
    if source.startswith(("http://", "https://")):
        norm = normalize_youtube_url(source)
        job.update(source_type="youtube", source_input=norm.canonical_url, normalized_video_id=norm.video_id)
    try:
        doc = run_lecture(job)
    except ValueError as error:
        print(f"Generation stopped: {error}")
        return None
    if doc is None:
        return None
    evidence_text = doc.evidenceTranscript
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
