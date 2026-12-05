"""Chapter-aware and timestamp-aware lightweight TF-IDF retrieval utilities."""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional

from langchain_community.retrievers import TFIDFRetriever
from langchain_core.documents import Document


def normalize_query(query: str) -> str:
    cleaned = re.sub(r"[^\w\s:\-]", " ", (query or "").strip())
    return " ".join(cleaned.split())


def extract_query_timestamp_seconds(query: str) -> Optional[int]:
    """Detect timestamps like '3:45' or '01:12:30' in a user question."""
    match = re.search(r"\b(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\b", query or "")
    if not match:
        return None
    h, m, s = match.groups()
    return (int(h) * 3600 if h else 0) + int(m) * 60 + int(s)


def retrieve_relevant_documents(
    docs: List[Document],
    question: str,
    k: int = 6,
) -> List[Document]:
    """Retrieve top-k chunks using TF-IDF plus timestamp & chapter-metadata boosting."""
    if not docs:
        return []

    norm_q = normalize_query(question) or question
    k_base = min(len(docs), max(k * 2, 8))
    retriever = TFIDFRetriever.from_documents(docs, k=k_base)
    candidates = retriever.invoke(norm_q)

    target_sec = extract_query_timestamp_seconds(question)
    q_terms = set(re.findall(r"[a-z0-9]{3,}", norm_q.lower()))

    scored: List[tuple[float, int, Document]] = []
    seen_contents = set()
    for rank, doc in enumerate(candidates):
        if doc.page_content in seen_contents:
            continue
        seen_contents.add(doc.page_content)

        score = float(k_base - rank)
        meta: Dict[str, Any] = doc.metadata or {}
        start_sec = meta.get("start_time")
        end_sec = meta.get("end_time")

        if target_sec is not None and isinstance(start_sec, int) and isinstance(end_sec, int):
            if start_sec <= target_sec <= end_sec:
                score += 10.0
            elif abs(start_sec - target_sec) <= 90:
                score += 4.0

        chap_title = str(meta.get("chapter_title") or "").lower()
        concept_title = str(meta.get("concept_title") or "").lower()
        if q_terms and any(t in chap_title or t in concept_title for t in q_terms):
            score += 2.5

        if meta.get("chunk_type") == "concept_note":
            score += 1.0

        scored.append((score, rank, doc))

    scored.sort(key=lambda item: (-item[0], item[1]))
    return [item[2] for item in scored[:k]]
