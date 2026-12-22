"""Pydantic v2 structured schemas for NotesGen AI 2.0 lectures, blocks, revision, and practice."""

from __future__ import annotations

from typing import List, Literal, Optional
from pydantic import BaseModel, Field

SourceAttribution = Literal["instructor", "ai_explanation", "ai_example", "transcript_quote"]

BlockType = Literal[
    "heading",
    "paragraph",
    "definition",
    "intuition",
    "analogy",
    "example",
    "step_list",
    "bullet_list",
    "table",
    "formula",
    "code",
    "diagram",
    "dry_run",
    "observation",
    "warning",
    "key_takeaway",
    "comparison",
    "question",
    "solution",
    "source_reference",
]

SubjectTemplate = Literal[
    "dsa",
    "programming",
    "mathematics",
    "science_engineering",
    "system_design_ai",
    "lld",
    "machine_learning",
    "general_theory",
]

QuestionType = Literal[
    "mcq",
    "true_false",
    "short_answer",
    "explain",
    "numerical",
    "coding",
    "flashcard",
]

DifficultyLevel = Literal["easy", "medium", "hard"]


class SourceReference(BaseModel):
    startTime: int = Field(ge=0, description="Start timestamp in seconds")
    endTime: int = Field(ge=0, description="End timestamp in seconds")
    label: Optional[str] = Field(default=None, description="Short context label for this timestamp span")


class FlowNode(BaseModel):
    id: str
    label: str
    detail: Optional[str] = None
    targets: List[str] = Field(default_factory=list)


class FlowDiagram(BaseModel):
    nodes: List[FlowNode]
    steps: List[str]

    def layers(self) -> List[List[FlowNode]]:
        """Bound diagram size and reject ambiguous, disconnected or cyclic graphs."""
        pending = {n.id: n for n in self.nodes}
        if not 2 <= len(pending) == len(self.nodes) <= 12 or not 1 <= len(self.steps) <= 5:
            raise ValueError("Invalid diagram size")
        if any(not s.strip() or len(s) > 320 for s in self.steps):
            raise ValueError("Invalid explanation")
        for n in self.nodes:
            if (not n.id.strip() or len(n.id) > 32 or not n.label.strip() or len(n.label) > 40
                    or len(n.detail or "") > 48 or len(n.targets) > 5
                    or len(set(n.targets)) != len(n.targets) or not set(n.targets) <= pending.keys()):
                raise ValueError("Invalid flow node")
        layers = []
        while pending:
            incoming = {t for n in pending.values() for t in n.targets}
            level = [n for n in pending.values() if n.id not in incoming]
            if not 1 <= len(level) <= 5 or (not layers and len(level) != 1):
                raise ValueError("Expected a single starting point and acyclic flow")
            layers.append(level)
            for n in level:
                del pending[n.id]
        ranks = {n.id: i for i, level in enumerate(layers) for n in level}
        if any(ranks[t] != ranks[n.id] + 1 for n in self.nodes for t in n.targets):
            raise ValueError("Edges must join adjacent rows")
        return layers


class ContentBlock(BaseModel):
    flow: Optional[FlowDiagram] = None
    type: BlockType
    title: Optional[str] = None
    content: Optional[str] = Field(default=None, description="Use flow for process diagrams. For other diagrams put complete Mermaid source here.")
    items: Optional[List[str]] = None
    headers: Optional[List[str]] = None
    rows: Optional[List[List[str]]] = None
    language: Optional[str] = None
    diagramType: Optional[str] = None
    sourceType: SourceAttribution = "instructor"
    startTime: Optional[int] = Field(default=None, ge=0)
    endTime: Optional[int] = Field(default=None, ge=0)


class PracticeQuestion(BaseModel):
    id: str
    type: QuestionType = "mcq"
    question: str
    options: Optional[List[str]] = None
    correctAnswer: str
    explanation: str
    conceptId: Optional[str] = None
    conceptTitle: Optional[str] = None
    timestamp: Optional[int] = Field(default=None, ge=0)
    difficulty: DifficultyLevel = "medium"


class RevisionItem(BaseModel):
    id: Optional[str] = None
    chapterId: Optional[str] = None
    title: str
    type: Literal[
        "summary",
        "definition",
        "intuition",
        "formula",
        "template",
        "comparison",
        "mistake",
        "flashcard",
        "checklist",
    ] = "summary"
    content: str
    front: Optional[str] = None
    back: Optional[str] = None
    formula: Optional[str] = None
    headers: Optional[List[str]] = None
    rows: Optional[List[List[str]]] = None


class Concept(BaseModel):
    id: str
    title: str
    summary: Optional[str] = None
    blocks: List[ContentBlock] = Field(default_factory=list)
    sourceReferences: List[SourceReference] = Field(default_factory=list)
    activeRecall: List[PracticeQuestion] = Field(default_factory=list)


class Chapter(BaseModel):
    id: str
    title: str
    startTime: int = Field(default=0, ge=0)
    endTime: int = Field(default=0, ge=0)
    objectives: List[str] = Field(default_factory=list)
    prerequisites: List[str] = Field(default_factory=list)
    concepts: List[Concept] = Field(default_factory=list)
    takeaways: List[str] = Field(default_factory=list)
    revision: List[RevisionItem] = Field(default_factory=list)
    practiceQuestions: List[PracticeQuestion] = Field(default_factory=list)


class SourceMetadata(BaseModel):
    type: Literal["youtube", "playlist_item", "upload"] = "youtube"
    videoId: Optional[str] = None
    url: Optional[str] = None
    title: Optional[str] = None
    channel: Optional[str] = None
    durationSeconds: Optional[int] = Field(default=None, ge=0)
    ingestionMethod: Literal["gemini_video", "youtube_transcript", "groq_whisper"] = "gemini_video"
    rangeStart: int = 0
    rangeEnd: Optional[int] = None
    timelineLimited: bool = False
    timelineNote: Optional[str] = None


class CoverageReport(BaseModel):
    measuredCoverageRatio: float = Field(default=0.0, ge=0.0, le=1.0)
    chaptersCovered: int = Field(default=0, ge=0)
    conceptsCount: int = Field(default=0, ge=0)
    instructorAnalogiesCount: int = Field(default=0, ge=0)
    sourceBackedChapters: int = Field(default=0, ge=0)
    methodology: str = "Deterministic segment-to-chapter timestamp and concept alignment check"
    notes: Optional[str] = None


class LectureDocument(BaseModel):
    schemaVersion: int = 2
    title: str
    subject: str = "General"
    detectedTemplate: SubjectTemplate = "general_theory"
    language: str = "english"
    source: SourceMetadata = Field(default_factory=SourceMetadata)
    chapters: List[Chapter] = Field(default_factory=list)
    revisionSummary: List[RevisionItem] = Field(default_factory=list)
    practiceBank: List[PracticeQuestion] = Field(default_factory=list)
    evidenceTranscript: str = ""
    coverage: CoverageReport = Field(default_factory=CoverageReport)


# ─── Intermediate LLM Extraction Schemas (for Gemini / Groq Structured Output) ──


class ChapterOutlineItem(BaseModel):
    id: str
    title: str
    startTime: int = Field(ge=0)
    endTime: int = Field(ge=0)
    topicSummary: str


class LectureOutlineResponse(BaseModel):
    title: str
    subject: str
    detectedTemplate: SubjectTemplate = "general_theory"
    chapters: List[ChapterOutlineItem]


class VideoEvidenceSegment(BaseModel):
    startTime: int = Field(ge=0)
    endTime: int = Field(ge=0)
    topic: str
    spokenSummary: str
    visualObservations: Optional[str] = None
    formulasOrCode: Optional[str] = None
    instructorAnalogies: Optional[List[str]] = None
    solvedExamples: Optional[str] = None


class VideoEvidenceExtraction(BaseModel):
    videoTitle: Optional[str] = None
    estimatedDurationSeconds: Optional[int] = Field(default=None, ge=0)
    detectedSubject: str = "General"
    detectedTemplate: SubjectTemplate = "general_theory"
    isEducational: bool = True
    educationalReason: str = ""
    segments: List[VideoEvidenceSegment] = Field(default_factory=list)


class ChapterGenerationPayload(BaseModel):
    objectives: List[str] = Field(default_factory=list)
    prerequisites: List[str] = Field(default_factory=list)
    concepts: List[Concept] = Field(default_factory=list)
    takeaways: List[str] = Field(default_factory=list)
    revision: List[RevisionItem] = Field(default_factory=list)
    practiceQuestions: List[PracticeQuestion] = Field(default_factory=list)


class BilingualConcept(Concept):
    hinglishExplanation: str = Field(min_length=1, description="Short Roman Hindi intuition using English technical terms")
    englishExplanation: Optional[str] = Field(default=None, description="One concise English explanation, separate from supporting examples")


class BilingualPayload(ChapterGenerationPayload):
    concepts: List[BilingualConcept]


class EnglishRepair(BaseModel):
    explanations: List[str] = Field(description="One English translation per input, in the same order")


def format_seconds(seconds: Optional[int]) -> str:
    if seconds is None or seconds < 0:
        return "00:00"
    mins, secs = divmod(int(seconds), 60)
    hours, mins = divmod(mins, 60)
    if hours > 0:
        return f"{hours:02d}:{mins:02d}:{secs:02d}"
    return f"{mins:02d}:{secs:02d}"


def render_lecture_document_to_markdown(doc: LectureDocument) -> str:
    """Render a v2 LectureDocument into clean, readable Markdown for search, fallback, and legacy compatibility."""
    lines: List[str] = [f"# {doc.title}", f"**Subject:** {doc.subject} | **Language:** {doc.language}", ""]

    for ch in doc.chapters:
        lines.append(f"## ⏱️ [{format_seconds(ch.startTime)} - {format_seconds(ch.endTime)}] {ch.title}")
        if ch.objectives:
            lines.append("### Learning Objectives")
            for obj in ch.objectives:
                lines.append(f"- {obj}")
        for concept in ch.concepts:
            lines.append(f"### {concept.title}")
            if concept.summary:
                lines.append(concept.summary)
            for block in concept.blocks:
                tag = f"[{block.sourceType}] " if block.sourceType != "instructor" else ""
                if block.title:
                    lines.append(f"**{block.title}**")
                if block.type == "code" and block.content:
                    lines.append(f"```{block.language or ''}\n{block.content}\n```")
                elif block.type == "formula" and block.content:
                    lines.append(f"$$\n{block.content}\n$$")
                elif block.type == "diagram" and block.flow:
                    lines.extend(f"{i}. {step}" for i, step in enumerate(block.flow.steps, 1))
                elif block.type == "diagram" and block.content:
                    lines.append(f"```mermaid\n{block.content}\n```")
                    lines.extend(f"- {item}" for item in block.items or [])
                elif block.items:
                    for idx, item in enumerate(block.items, 1):
                        prefix = f"{idx}." if block.type == "step_list" else "-"
                        lines.append(f"{prefix} {item}")
                elif block.headers and block.rows:
                    lines.append("| " + " | ".join(block.headers) + " |")
                    lines.append("| " + " | ".join(["---"] * len(block.headers)) + " |")
                    for row in block.rows:
                        lines.append("| " + " | ".join(row) + " |")
                elif block.content:
                    lines.append(f"{tag}{block.content}")
            lines.append("")
        if ch.takeaways:
            lines.append("### Key Takeaways")
            for t in ch.takeaways:
                lines.append(f"- {t}")
        lines.append("\n---\n")

    return "\n".join(lines).strip()
