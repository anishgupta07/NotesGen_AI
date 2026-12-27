"""Deterministic and optional LLM-backed evaluation metrics for NotesGen AI 2.0."""

from __future__ import annotations

import re
from typing import Any, Dict, List

from core.ai.note_schemas import LectureDocument

_HINGLISH_MARKERS = {
    "hai",
    "hain",
    "mein",
    "hum",
    "ko",
    "ka",
    "ki",
    "ke",
    "se",
    "par",
    "aur",
    "yeh",
    "isko",
    "kyunki",
    "jab",
    "tab",
    "phir",
    "samjho",
    "pehle",
}


def evaluate_lecture_document(doc: LectureDocument) -> Dict[str, Any]:
    """Run deterministic quality checks across structure, timestamps, repetition, and language."""
    # 1. Structural validity
    has_chapters = len(doc.chapters) > 0
    total_concepts = sum(len(c.concepts) for c in doc.chapters)
    non_empty_concepts = sum(1 for c in doc.chapters for concept in c.concepts if len(concept.blocks) > 0)
    structural_validity = 1.0 if (has_chapters and total_concepts > 0 and non_empty_concepts == total_concepts) else (
        round(non_empty_concepts / max(1, total_concepts), 2) if total_concepts else 0.0
    )

    # 2. Concept coverage (deterministic ratio from chapters & coverage report)
    concept_coverage = doc.coverage.measuredCoverageRatio if doc.coverage else (1.0 if total_concepts >= len(doc.chapters) else 0.5)

    # 3. Timestamp accuracy (all chapter/concept timestamps monotonic & non-negative)
    ts_checks = 0
    ts_valid = 0
    limit = doc.source.rangeEnd or doc.source.durationSeconds
    for ch in doc.chapters:
        ts_checks += 1
        if doc.source.rangeStart <= ch.startTime <= ch.endTime and (not limit or ch.endTime <= limit):
            ts_valid += 1
        for concept in ch.concepts:
            for ref in concept.sourceReferences:
                ts_checks += 1
                if ch.startTime <= ref.startTime <= ref.endTime <= ch.endTime:
                    ts_valid += 1
    timestamp_accuracy = round(ts_valid / max(1, ts_checks), 2)

    # 4. Analogy preservation & honest attribution
    instructor_analogies = 0
    total_analogies = 0
    for ch in doc.chapters:
        for concept in ch.concepts:
            for blk in concept.blocks:
                if blk.type == "analogy":
                    total_analogies += 1
                    if blk.sourceType == "instructor":
                        instructor_analogies += 1
    analogy_preservation = 1.0 if (not total_analogies or instructor_analogies > 0) else 0.7

    # 5. Repetition detection (duplicate block texts across concepts)
    block_texts: List[str] = []
    for ch in doc.chapters:
        for concept in ch.concepts:
            for blk in concept.blocks:
                lines = blk.items if blk.type in {"bullet_list", "step_list"} else [blk.content]
                for line in lines or []:
                    if line and len(line.strip()) > 30:
                        block_texts.append(re.sub(r"\s+", " ", line.strip().lower()))
    unique_count = len(set(block_texts))
    repetition_free_score = round(unique_count / len(block_texts), 2) if block_texts else 1.0

    # 6. Language consistency (English vs Hinglish marker check)
    sample_text = " ".join(
        (blk.content or " ".join(blk.items or []))
        for ch in doc.chapters
        for concept in ch.concepts
        for blk in concept.blocks
        if blk.type in {"paragraph", "intuition", "analogy", "definition", "bullet_list", "step_list"}
    ).lower()
    hinglish_hits = sum(1 for w in re.findall(r"[a-z]+", sample_text) if w in _HINGLISH_MARKERS)
    if doc.language == "bilingual":
        language_consistency = float(all(any(b.title == "Hinglish intuition" for b in c.blocks)
                                         for ch in doc.chapters for c in ch.concepts))
    elif doc.language.lower() in {"hinglish", "hindi"}:
        language_consistency = 1.0 if hinglish_hits >= 3 else (0.6 if hinglish_hits >= 1 else 0.25)
    else:
        language_consistency = 1.0 if hinglish_hits <= 2 else 0.5

    # 7. Explanation quality heuristic (presence of intuition/example/takeaways)
    has_intuition = any(
        blk.type in {"intuition", "example", "step_list"}
        for ch in doc.chapters
        for concept in ch.concepts
        for blk in concept.blocks
    )
    has_takeaways = any(bool(ch.takeaways) for ch in doc.chapters)
    explanation_quality = 1.0 if (has_intuition and has_takeaways) else (0.7 if has_intuition or has_takeaways else 0.4)

    # 8. Faithfulness heuristic (chapters grounded in non-empty source evidence)
    faithfulness = 1.0 if (doc.evidenceTranscript and ts_valid == ts_checks) else 0.75

    overall = round(
        (
            structural_validity
            + concept_coverage
            + timestamp_accuracy
            + analogy_preservation
            + repetition_free_score
            + language_consistency
            + explanation_quality
            + faithfulness
        )
        / 8.0,
        2,
    )

    return {
        "overall_score": overall,
        "metrics": {
            "structural_validity": structural_validity,
            "concept_coverage": concept_coverage,
            "timestamp_accuracy": timestamp_accuracy,
            "analogy_preservation": analogy_preservation,
            "repetition_score": repetition_free_score,
            "language_consistency": language_consistency,
            "explanation_quality": explanation_quality,
            "faithfulness": faithfulness,
        },
        "warnings": _collect_warnings(
            structural_validity,
            timestamp_accuracy,
            repetition_free_score,
            language_consistency,
        ),
    }


def _collect_warnings(
    structural: float,
    timestamps: float,
    repetition: float,
    language: float,
) -> List[str]:
    warnings: List[str] = []
    if structural < 1.0:
        warnings.append("Some concepts have missing or empty content blocks.")
    if timestamps < 1.0:
        warnings.append("One or more source timestamp ranges need normalization.")
    if repetition < 0.85:
        warnings.append("Detected repeated explanatory blocks across concepts.")
    if language < 0.6:
        warnings.append("Language consistency check flagged mixed language style.")
    return warnings


_RAG_STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "what", "why", "how",
    "when", "where", "who", "which", "does", "did", "are", "was", "were", "can",
    "could", "would", "should", "have", "has", "had", "use", "using", "about",
}


def evaluate_rag_response(
    question: str,
    retrieved_docs: List[Dict[str, Any]],
    answer: str,
) -> Dict[str, Any]:
    """Deterministic RAG retrieval relevance and grounding check."""
    q_tokens = {
        t for t in re.findall(r"[a-z0-9]{3,}", (question or "").lower()) if t not in _RAG_STOPWORDS
    }
    ctx_text = " ".join((d.get("content") or "") for d in retrieved_docs).lower()
    ctx_tokens = {
        t for t in re.findall(r"[a-z0-9]{3,}", ctx_text) if t not in _RAG_STOPWORDS
    }
    ans_tokens = {
        t for t in re.findall(r"[a-z0-9]{3,}", (answer or "").lower()) if t not in _RAG_STOPWORDS
    }

    retrieval_relevance = round(len(q_tokens & ctx_tokens) / max(1, len(q_tokens)), 2) if q_tokens else 0.0
    answer_grounding = round(len(ans_tokens & ctx_tokens) / max(1, min(len(ans_tokens), 40)), 2) if ans_tokens else 0.0

    return {
        "retrieval_relevance": min(1.0, retrieval_relevance),
        "answer_grounding": min(1.0, answer_grounding),
    }
