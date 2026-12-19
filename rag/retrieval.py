"""Chapter-aware and timestamp-aware lightweight TF-IDF retrieval utilities."""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional

from sklearn.feature_extraction.text import TfidfVectorizer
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
    # Score every chunk so a precise timestamp can win even with no keyword overlap.
    vectorizer = TfidfVectorizer(token_pattern=r"(?u)\b\w+\b", ngram_range=(1, 2))
    try:
        matrix = vectorizer.fit_transform([doc.page_content for doc in docs])
        similarity = (matrix @ vectorizer.transform([norm_q]).T).toarray().ravel()
    except ValueError:
        similarity = [0.0] * len(docs)

    target_sec = extract_query_timestamp_seconds(question)
    q_terms = set(re.findall(r"[a-z0-9]{3,}", norm_q.lower()))

    scored: List[tuple[float, int, Document]] = []
    for rank, doc in enumerate(docs):
        score = float(similarity[rank])
        meta: Dict[str, Any] = doc.metadata or {}
        start_sec = meta.get("start_time")
        end_sec = meta.get("end_time")

        if target_sec is not None and isinstance(start_sec, int) and isinstance(end_sec, int):
            if start_sec <= target_sec <= end_sec:
                score += 2.0
            elif abs(start_sec - target_sec) <= 90:
                score += 0.35

        chap_title = str(meta.get("chapter_title") or "").lower()
        concept_title = str(meta.get("concept_title") or "").lower()
        if q_terms and any(t in chap_title or t in concept_title for t in q_terms):
            score += 0.15

        if score <= 0:
            continue
        if meta.get("chunk_type") == "source_evidence":
            score += 0.05

        scored.append((score, rank, doc))

    scored.sort(key=lambda item: (-item[0], item[1]))
    unique = {}
    for _, _, doc in scored:
        unique.setdefault(doc.page_content, doc)
    return list(unique.values())[:k]
