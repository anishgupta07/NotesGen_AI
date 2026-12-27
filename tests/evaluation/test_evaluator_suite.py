"""Evaluation fixtures and deterministic quality metric tests."""

from __future__ import annotations

from core.ai.evaluator import evaluate_lecture_document, evaluate_rag_response
from core.ai.note_schemas import (
    Chapter,
    Concept,
    ContentBlock,
    CoverageReport,
    LectureDocument,
    SourceMetadata,
    SourceReference,
)


def test_hinglish_dsa_lecture_evaluation():
    doc = LectureDocument(
        title="BFS Graph Traversal",
        subject="Data Structures",
        detectedTemplate="dsa",
        language="hinglish",
        source=SourceMetadata(type="youtube", videoId="8hly31xKli0", ingestionMethod="gemini_video"),
        evidenceTranscript="[00:00] BFS mein queue use hota hai. [01:00] Ripples analogy.",
        chapters=[
            Chapter(
                id="ch-1",
                title="Queue Intuition",
                startTime=0,
                endTime=120,
                concepts=[
                    Concept(
                        id="c-1",
                        title="Why Queue?",
                        blocks=[
                            ContentBlock(
                                type="intuition",
                                content="BFS mein hum pehle current node ke saare neighbours visit karte hain, phir next level par jaate hain.",
                                sourceType="instructor",
                                startTime=10,
                            ),
                            ContentBlock(
                                type="analogy",
                                content="Yeh bilkul paani mein patthar phenkne se banne wali ripples jaisa hai.",
                                sourceType="instructor",
                                startTime=45,
                            ),
                            ContentBlock(
                                type="example",
                                content="Root node 0 se start karke 1 aur 2 queue mein daalte hain.",
                                sourceType="ai_example",
                            ),
                        ],
                        sourceReferences=[SourceReference(startTime=0, endTime=120)],
                    )
                ],
                takeaways=["Queue FIFO order preserve karti hai."],
            )
        ],
        coverage=CoverageReport(measuredCoverageRatio=1.0, chaptersCovered=1, conceptsCount=1),
    )

    report = evaluate_lecture_document(doc)
    assert report["overall_score"] >= 0.85
    assert report["metrics"]["structural_validity"] == 1.0
    assert report["metrics"]["language_consistency"] == 1.0
    assert report["metrics"]["analogy_preservation"] == 1.0
    assert report["metrics"]["timestamp_accuracy"] == 1.0


def test_rag_retrieval_relevance_and_grounding_evaluation():
    docs = [
        {"content": "[Chapter: Queue Intuition | Timestamp: 00:45] BFS uses a FIFO queue like ripples in water."},
        {"content": "Time complexity of BFS with adjacency list is O(V + E)."},
    ]
    eval_res = evaluate_rag_response(
        question="Why does BFS use a FIFO queue and what is the time complexity?",
        retrieved_docs=docs,
        answer="BFS uses a FIFO queue (similar to ripples in water at 00:45) and runs in O(V + E) time.",
    )
    assert eval_res["retrieval_relevance"] >= 0.5
    assert eval_res["answer_grounding"] >= 0.5
