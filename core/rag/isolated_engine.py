"""Topic-isolated, user-isolated RAG engine using lightweight TF-IDF (< 1MB RAM)."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

from langchain_core.documents import Document
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langsmith import traceable

from core.config import get_settings
from core.db import get_chat, postgres_enabled
from core.security.guardrail import sanitize_untrusted_text
from core.ai.prompts import language_key, render_prompt
from core.ai.provider_router import (
    extract_and_log_token_usage,
    extract_text_from_llm_response,
    get_text_llm,
    invoke_gemini_text,
    invoke_gemini_vision,
    setup_langsmith_tracing,
    stream_text,
)
from core.security.rate_limiter import ProviderUnavailableError, QuotaExceededError, retry_with_backoff
from core.ai.quality import strip_inline_markup
from core.ai.note_schemas import LectureDocument, format_seconds


def _get_vector_dir() -> Path:
    settings = get_settings()
    settings.ensure_directories()
    return settings.data_dir / "vector_db"


def _store_path(chat_id: str) -> Path:
    clean_id = re.sub(r"[^a-zA-Z0-9_]", "_", chat_id)
    return _get_vector_dir() / f"{clean_id}.json"


def _extract_line_timestamp(text: str) -> Optional[int]:
    m = re.search(r"\[(?:(\d+):)?(\d+):(\d+)", text or "")
    if not m:
        return None
    h, mins, secs = m.groups()
    return (int(h) * 3600 if h else 0) + int(mins) * 60 + int(secs)


def build_isolated_vector_store(
    chat_id: str,
    transcript: str,
    structured_doc: Optional[LectureDocument] = None,
    user_id: Optional[str] = None,
) -> None:
    """Persist per-lecture RAG chunks (transcript + multimodal evidence + generated concepts/analogies)."""
    doc_data = _document_chunks(chat_id, transcript, structured_doc, user_id)
    with open(_store_path(chat_id), "w", encoding="utf-8") as f:
        json.dump(doc_data, f, ensure_ascii=False)


def _document_chunks(chat_id, transcript, structured_doc, user_id):
    doc_data: List[Dict[str, Any]] = []
    idx = 0

    # 1. Index authorized transcript / multimodal lecture evidence
    if transcript and transcript.strip():
        splitter = RecursiveCharacterTextSplitter(chunk_size=650, chunk_overlap=90)
        chunks = splitter.split_text(transcript)
        stamps = [_extract_line_timestamp(c) for c in chunks]
        for i, chunk in enumerate(chunks):
            ts = stamps[i]
            next_ts = next((s for s in stamps[i + 1 :] if s is not None and ts is not None and s >= ts), None)
            doc_data.append(
                {
                    "content": chunk,
                    "chunk_index": idx,
                    "chat_id": chat_id,
                    "user_id": user_id,
                    "chunk_type": "source_evidence",
                    "start_time": ts,
                    "end_time": next_ts if next_ts is not None else ((ts + 120) if ts is not None else None),
                }
            )
            idx += 1

    # 2. Index generated chapter concepts, analogies, formulas, and examples
    if structured_doc:
        for ch in structured_doc.chapters:
            for concept in ch.concepts:
                parts = [f"Chapter: {ch.title} [{format_seconds(ch.startTime)} - {format_seconds(ch.endTime)}]"]
                parts.append(f"Concept: {concept.title}")
                if concept.summary:
                    parts.append(concept.summary)
                for blk in concept.blocks:
                    label = f"[{blk.type}/{blk.sourceType}]"
                    if blk.flow:
                        parts.extend(blk.flow.steps)
                    elif blk.content:
                        parts.append(f"{label} {blk.content}")
                    elif blk.items:
                        parts.append(f"{label} " + "; ".join(blk.items))
                start_t = concept.sourceReferences[0].startTime if concept.sourceReferences else ch.startTime
                end_t = concept.sourceReferences[0].endTime if concept.sourceReferences else ch.endTime
                doc_data.append(
                    {
                        "content": strip_inline_markup("\n".join(parts))[:1800],
                        "chunk_index": idx,
                        "chat_id": chat_id,
                        "user_id": user_id,
                        "chunk_type": "concept_note",
                        "chapter_id": ch.id,
                        "chapter_title": ch.title,
                        "concept_title": concept.title,
                        "start_time": start_t,
                        "end_time": end_t,
                    }
                )
                idx += 1

    return doc_data


def _load_documents(
    chat_id: str,
    user_id: Optional[str] = None,
    chat: Optional[Dict[str, Any]] = None,
) -> List[Document]:
    docs: List[Document] = []
    raw = []
    chat_record = chat
    if postgres_enabled() and user_id:
        # The saved lecture is the source of truth even on a freshly deployed host.
        chat_record = chat_record if chat_record is not None else get_chat(chat_id, user_id=user_id)
        if chat_record:
            structured = chat_record.get("structured_notes")
            doc = LectureDocument.model_validate(structured) if structured else None
            raw = _document_chunks(chat_id, chat_record.get("transcript") or "", doc, user_id) if doc else []
    else:
        try:
            raw = json.loads(_store_path(chat_id).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass
    for item in raw:
        if not isinstance(item, dict) or not item.get("content"):
            continue
        if user_id and item.get("user_id") != user_id:
            continue
        docs.append(Document(page_content=item["content"],
                             metadata={k: v for k, v in item.items() if k != "content"}))

    if not docs:
        if chat_record is None:
            chat_record = get_chat(chat_id, user_id=user_id)
        if chat_record:
            fallback_text = "\n\n".join(
                part for part in (chat_record.get("transcript"), chat_record.get("notes")) if part and part.strip()
            )
            if fallback_text:
                splitter = RecursiveCharacterTextSplitter(chunk_size=650, chunk_overlap=90)
                for i, c in enumerate(splitter.split_text(fallback_text)):
                    docs.append(
                        Document(
                            page_content=c,
                            metadata={"chunk_index": i, "chat_id": chat_id, "chunk_type": "source_evidence"},
                        )
                    )

    if not docs:
        docs = [Document(page_content="No transcript or note context is available for this lecture.", metadata={})]

    return docs


def _format_context(docs: List[Document]) -> str:
    formatted = []
    for doc in docs:
        meta = doc.metadata or {}
        chapter = meta.get("chapter_title")
        start_t = meta.get("start_time")
        tag_parts = []
        if chapter:
            tag_parts.append(f"Chapter: {chapter}")
        if isinstance(start_t, int):
            tag_parts.append(f"Timestamp: {format_seconds(start_t)}")
        tag = f"[{' | '.join(tag_parts)}]\n" if tag_parts else ""
        formatted.append(tag + sanitize_untrusted_text(doc.page_content, max_len=2000))
    return "\n\n---\n\n".join(formatted)


def _tutor_response(
    chat_id: str,
    question: str,
    video_title: str,
    language: str = "english",
    recent_history: Optional[list] = None,
    user_id: Optional[str] = None,
    streaming: bool = False,
    chat: Optional[Dict[str, Any]] = None,
    image_bytes: Optional[bytes] = None,
    image_mime: Optional[str] = None,
    chapter_title: Optional[str] = None,
):
    """Answer user doubts strictly grounded in the active lecture with source citations and injection protection."""
    from core.graphs.tutor import TutorRun, tutor_graph

    run = TutorRun(
        chat_id,
        question,
        video_title,
        language,
        recent_history or [],
        user_id,
        streaming,
        chat,
        image_bytes=image_bytes,
        image_mime=image_mime,
        chapter_title=chapter_title,
    )
    tutor_graph.invoke({}, context=run)
    return run.answer


def _answer_from_context(
    clean_question,
    video_title,
    language,
    recent_history,
    context_str,
    streaming,
    image_bytes: Optional[bytes] = None,
    image_mime: Optional[str] = None,
    chapter_title: Optional[str] = None,
):
    history_context = ""
    if recent_history:
        history_lines = [
            f"{m['role'].capitalize()}: {sanitize_untrusted_text(m.get('content', ''), 600)}"
            for m in recent_history[-4:]
        ]
        history_context = render_prompt("tutor", "history", messages="\n".join(history_lines)) + "\n\n"

    system_prompt = render_prompt(
        "tutor", "system", video_title=sanitize_untrusted_text(video_title, 180),
        lang_rule=render_prompt("tutor", language_key(language)),
        history_context=history_context, context=context_str,
    )
    settings = get_settings()

    if image_bytes and image_mime:
        if not settings.has_gemini():
            raise ProviderUnavailableError("Sketch review requires Gemini vision to be configured on the server.")
        chapter_line = f"Active chapter: {sanitize_untrusted_text(chapter_title, 160)}\n" if chapter_title else ""
        vision_prompt = (
            f"{chapter_line}"
            "The learner attached a snapshot of their whiteboard sketch for this lecture. "
            "Critique the sketch directly against the lecture concepts: call out what is accurate, "
            "missing layers/connections, single points of failure, race/stale-read/eviction risks, "
            "or DSA trace mistakes, and suggest concrete next improvements.\n\n"
            f"Learner question: {clean_question}"
        )
        answer_text, _ = retry_with_backoff(
            lambda: invoke_gemini_vision(
                system_prompt=system_prompt,
                user_prompt=vision_prompt,
                image_bytes=image_bytes,
                image_mime=image_mime,
                step_name="Whiteboard Sketch Review",
            ),
            provider="gemini",
            max_attempts=2,
        )
        return answer_text

    messages = [
        SystemMessage(content=system_prompt),
        HumanMessage(content=clean_question),
    ]
    try:
        llm = get_text_llm(temperature=0.2, max_tokens=1500)
        provider = "groq" if settings.has_groq() else "gemini"
        if streaming:
            def start():
                chunks = iter(llm.stream(messages))
                return next(chunks), chunks

            first, rest = retry_with_backoff(start, provider=provider, max_attempts=2)
            return _answer_chunks(first, rest, llm)
        response = retry_with_backoff(lambda: llm.invoke(messages), provider=provider, max_attempts=2)
        extract_and_log_token_usage(response, model_name=provider, step_name="RAG Doubt Tutor")
        answer_text = extract_text_from_llm_response(response.content).strip()
        if answer_text:
            return answer_text
        raise RuntimeError("No AI provider returned an answer.")
    except (QuotaExceededError, ProviderUnavailableError):
        raise
    except Exception:
        if settings.has_gemini():
            answer_text, _ = retry_with_backoff(
                lambda: invoke_gemini_text(
                    system_prompt=system_prompt,
                    user_prompt=clean_question,
                    temperature=0.2,
                    max_tokens=1500,
                    step_name="RAG Doubt Tutor Fallback",
                ),
                provider="gemini",
                max_attempts=1,
            )
            return answer_text
        raise

def _answer_chunks(first, rest, llm):
    from itertools import chain

    last_usage = None
    # Once a chunk is visible, retrying would duplicate the beginning of the answer.
    for chunk in chain((first,), rest):
        if getattr(chunk, "usage_metadata", None) or (getattr(chunk, "response_metadata", None) or {}).get("token_usage"):
            last_usage = chunk
        text = stream_text(chunk.content)
        if text:
            yield text
    if last_usage is not None:
        extract_and_log_token_usage(last_usage, model_name=getattr(llm, "model_name", "stream"), step_name="RAG Doubt Tutor")


@traceable(name="rag_doubt_tutor", run_type="chain")
def query_isolated_rag(*args, **kwargs) -> str:
    return _tutor_response(*args, **kwargs)


@traceable(name="rag_doubt_tutor_stream", run_type="chain")
def stream_isolated_rag(**kwargs):
    answer = _tutor_response(**kwargs, streaming=True)
    if isinstance(answer, str):
        yield answer
    else:
        yield from answer
