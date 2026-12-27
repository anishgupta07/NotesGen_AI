"""Stop invalid or unsupported questions before opening a model stream."""

from collections.abc import Iterator
from dataclasses import dataclass
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.runtime import Runtime

from core.rag import isolated_engine as engine
from core.rag.retrieval import retrieve_relevant_documents
from core.security.guardrail import detect_prompt_injection, sanitize_untrusted_text


class TutorState(TypedDict, total=False):
    allowed: bool
    supported: bool


@dataclass
class TutorRun:
    chat_id: str
    question: str
    video_title: str
    language: str
    history: list
    user_id: str | None
    streaming: bool
    chat: dict | None
    image_bytes: bytes | None = None
    image_mime: str | None = None
    chapter_title: str | None = None
    evidence: str = ""
    answer: str | Iterator[str] = ""


def screen(state: TutorState, runtime: Runtime[TutorRun]):
    run = runtime.context
    run.question = sanitize_untrusted_text(run.question, max_len=1500).strip()
    if not run.question:
        run.answer = "Please enter a question about this lecture."
    elif detect_prompt_injection(run.question):
        run.answer = (
            f"I can only answer educational questions grounded in '{run.video_title}'. "
            "Please ask a question about the concepts covered in this lecture."
        )
    return {"allowed": not run.answer}


def retrieve(state: TutorState, runtime: Runtime[TutorRun]):
    run = runtime.context
    docs = engine._load_documents(run.chat_id, user_id=run.user_id, chat=run.chat)
    query = f"{run.chapter_title} {run.question}".strip() if run.chapter_title else run.question
    if len(query.split()) <= 6 and ":" not in query:
        previous = " ".join(m.get("content", "")[:120] for m in run.history[-2:])
        query = f"{run.video_title} {previous} {query}".strip()
    selected = retrieve_relevant_documents(docs, query, k=6)
    if not selected:
        run.answer = "I couldn't find supporting material in this lecture. Try a chapter title or timestamp."
        return {"supported": False}
    run.evidence = engine._format_context(selected)
    return {"supported": True}


def answer(state: TutorState, runtime: Runtime[TutorRun]):
    run = runtime.context
    # The caller consumes the iterator. Never buffer or replay a visible stream.
    run.answer = engine._answer_from_context(
        run.question,
        run.video_title,
        run.language,
        run.history,
        run.evidence,
        run.streaming,
        image_bytes=run.image_bytes,
        image_mime=run.image_mime,
        chapter_title=run.chapter_title,
    )
    return {}


def _compile():
    graph = StateGraph(TutorState, context_schema=TutorRun)
    graph.add_node(screen)
    graph.add_node(retrieve)
    graph.add_node(answer)
    graph.add_edge(START, "screen")
    graph.add_conditional_edges("screen", lambda s: s["allowed"], {True: "retrieve", False: END})
    graph.add_conditional_edges("retrieve", lambda s: s["supported"], {True: "answer", False: END})
    graph.add_edge("answer", END)
    return graph.compile(name="lecture_tutor")


tutor_graph = _compile()
