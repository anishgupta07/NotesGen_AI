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
    startTime: int = Field(ge=0, description="Absolute start timestamp in integer seconds from the original video.")
    endTime: int = Field(ge=0, description="Absolute end timestamp in integer seconds within the chapter bounds.")
    label: Optional[str] = Field(default=None, description="Context label for this timestamp span.")


FlowRole = Literal[
    "client",
    "mobile",
    "user",
    "browser",
    "load_balancer",
    "gateway",
    "cdn",
    "server",
    "worker",
    "cache",
    "database",
    "object_storage",
    "queue",
    "lock",
    "security",
    "file",
    "decision",
    "warning",
    "note",
]


class FlowEdgeLabel(BaseModel):
    target: str = Field(description="Target node id from targets.")
    label: str = Field(description="Short edge label (e.g., 'POST /upload', '5x400KB', 'cache miss').")


class FlowNode(BaseModel):
    id: str = Field(description="Unique short ASCII id (e.g., client, lb, srv1, cache, db1).")
    label: str = Field(description="Real component/actor label in ascending order (e.g., Riya's Phone, Server 1, Photos Table DB). Avoid generic Start/End labels.")
    detail: Optional[str] = Field(default=None, description="Mechanical role or latency detail (e.g., '<1ms HIT', 'Read replica').")
    role: Optional[FlowRole] = Field(default=None, description="Semantic icon/color role for Excalidraw-style rendering.")
    group: Optional[str] = Field(default=None, description="Optional architectural layer box name (e.g., 'Client Side', 'Backend Layer', 'Storage Layer').")
    badge: Optional[str] = Field(default=None, description="Optional short mono pill badge (e.g., '2 MB', 'RAM', 'S3', 'SQL', 'TTL 5s').")
    edgeLabels: Optional[List[FlowEdgeLabel]] = Field(
        default=None,
        description="Optional list of outgoing edge labels (e.g., [{'target': 'api', 'label': 'POST /upload'}]).",
    )
    targets: List[str] = Field(
        default_factory=list,
        description="Next node ids in reading order; preserve ascending sibling order (e.g., ['srv1', 'srv2', 'srv3']).",
    )


class FlowDiagram(BaseModel):
    nodes: List[FlowNode] = Field(
        description="Ordered list of nodes from entry point to sink. Keep numbered siblings sorted ascending (Server 1, Server 2, Server 3)."
    )
    steps: List[str] = Field(
        description="1-5 mechanical reading-order explanations describing what happens at each edge/branch. Do NOT prefix strings with '1. ', '-', or '•'."
    )

    def layers(self) -> List[List[FlowNode]]:
        """Bound diagram size and reject ambiguous, disconnected or cyclic graphs."""
        pending = {n.id: n for n in self.nodes}
        if not 2 <= len(pending) == len(self.nodes) <= 12 or not 1 <= len(self.steps) <= 5:
            raise ValueError("Invalid diagram size")
        if any(not s.strip() or len(s) > 420 for s in self.steps):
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
    flow: Optional[FlowDiagram] = Field(
        default=None,
        description="Structured acyclic process diagram for simple branching flows. Preserve ascending sibling node order.",
    )
    type: BlockType = Field(
        description=(
            "Semantic block role. Use 'paragraph' for 2-4 sentence teaching prose; 'definition'/'observation' for Problem Context "
            "or visual/whiteboard notes; 'analogy' for instructor analogies; 'step_list' for under-the-hood ordered sequences "
            "with branch/edge cases; 'example' for connected timeline walkthroughs; 'warning' for failure modes/misconceptions; "
            "'comparison'/'table' for trade-offs; 'diagram' for architecture/Before/After visuals; 'key_takeaway' sparingly "
            "for a concept-level takeaway (do not copy verbatim into chapter takeaways)."
        )
    )
    title: Optional[str] = Field(
        default=None,
        description="Descriptive plain-text heading (e.g., 'Problem Context', 'Before: Without Cache', 'After: With Shared Cache'). Never emit an empty block with only a title.",
    )
    content: Optional[str] = Field(
        default=None,
        description=(
            "Non-empty body content. For core prose paragraphs, write 2-4 sentences explaining WHAT it is, WHY it exists, "
            "and HOW it works mechanically, preserving exact lecture numbers and analogies. For worked examples, write a "
            "connected timeline walkthrough with concrete inputs, state changes, and layer behavior. For Mermaid diagrams, "
            "put complete valid Mermaid source here without fences."
        ),
    )
    items: Optional[List[str]] = Field(
        default=None,
        description=(
            "List strings for step_list, bullet_list, or diagram observations. Each step must explain what happens under the hood "
            "and branch/edge-case behavior where relevant (hit vs miss, stale reads, cold cache). "
            "NEVER prefix items with '1. ', '2) ', '-', '•', or '*'."
        ),
    )
    headers: Optional[List[str]] = Field(default=None, description="Column headers for table, comparison, or dry_run blocks.")
    rows: Optional[List[List[str]]] = Field(default=None, description="Data rows matching headers length for table, comparison, or dry_run blocks.")
    language: Optional[str] = Field(default=None, description="Programming language identifier for code blocks (e.g., python, java, sql).")
    diagramType: Optional[str] = Field(default=None, description="Either 'flow' (with flow object) or 'mermaid' (with Mermaid syntax in content).")
    sourceType: SourceAttribution = Field(
        default="instructor",
        description="Attribution: 'instructor' for lecture-supported facts, 'transcript_quote' for verbatim quotes, 'ai_explanation' for mechanical clarifications, 'ai_example' for illustrative examples.",
    )
    startTime: Optional[int] = Field(
        default=None,
        ge=0,
        description="Set ONLY when this specific block jumps to a distinct timestamp different from its parent concept/chapter startTime.",
    )
    endTime: Optional[int] = Field(default=None, ge=0, description="Optional end timestamp in seconds within chapter bounds.")


class PracticeQuestion(BaseModel):
    id: str
    type: QuestionType = Field(default="mcq", description="Question format; prefer mcq, true_false, or explain.")
    question: str = Field(description="Clear, answerable question testing genuine understanding or an edge case from the chapter.")
    options: Optional[List[str]] = Field(default=None, description="4 distinct options for mcq, or ['True', 'False'] for true_false. Do not prefix with A)/B).")
    correctAnswer: str = Field(description="Exact text matching the winning option for mcq/true_false, or a complete model answer.")
    explanation: str = Field(description="Thorough explanation of WHY the answer is correct and why common distractors fail.")
    conceptId: Optional[str] = None
    conceptTitle: Optional[str] = None
    timestamp: Optional[int] = Field(default=None, ge=0, description="Supported absolute timestamp in seconds within the chapter.")
    difficulty: DifficultyLevel = "medium"


class RevisionItem(BaseModel):
    id: Optional[str] = None
    chapterId: Optional[str] = None
    title: str = Field(description="Clear topic heading for the revision item.")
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
    content: str = Field(description="Specific revision insight, pitfall, or formula note preserving exact numbers and distinctions.")
    front: Optional[str] = Field(default=None, description="Flashcard question prompt when type='flashcard'.")
    back: Optional[str] = Field(default=None, description="Flashcard answer when type='flashcard'.")
    formula: Optional[str] = Field(default=None, description="KaTeX formula without $$ delimiters when type='formula'.")
    headers: Optional[List[str]] = None
    rows: Optional[List[List[str]]] = None


class Concept(BaseModel):
    id: str
    title: str = Field(description="Specific concept heading distinct from the chapter title when a chapter has multiple concepts.")
    summary: Optional[str] = Field(
        default=None,
        description="2-sentence conceptual framing explaining the core problem and intuition (do not duplicate the first block verbatim).",
    )
    blocks: List[ContentBlock] = Field(
        default_factory=list,
        description="Ordered teaching blocks building intuition -> mechanism -> diagram (Before/After if contrasting) -> connected worked example -> trade-offs/warnings.",
    )
    sourceReferences: List[SourceReference] = Field(default_factory=list, description="Absolute integer timestamp spans supporting this concept.")
    activeRecall: List[PracticeQuestion] = Field(default_factory=list, description="Optional targeted recall questions tied to this concept.")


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
    title: str = Field(description="Clear topic-transition chapter title.")
    startTime: int = Field(ge=0, description="Absolute start timestamp in integer seconds.")
    endTime: int = Field(ge=0, description="Absolute end timestamp in integer seconds.")
    topicSummary: str = Field(
        description="1-2 clear, informative sentences naming the main concepts, mechanisms, analogies, exact numbers, and any diagram opportunity."
    )


class LectureOutlineResponse(BaseModel):
    title: str
    subject: str
    detectedTemplate: SubjectTemplate = "general_theory"
    chapters: List[ChapterOutlineItem]


class VideoEvidenceSegment(BaseModel):
    startTime: int = Field(ge=0)
    endTime: int = Field(ge=0)
    topic: str
    spokenSummary: str = Field(description="Detailed summary preserving exact numbers, units, ratios, and mechanical reasoning.")
    visualObservations: Optional[str] = Field(default=None, description="Whiteboard/slide diagrams, arrow directions, and exact numbered labels (e.g., Server 1, Server 2).")
    formulasOrCode: Optional[str] = None
    instructorAnalogies: Optional[List[str]] = Field(default=None, description="Instructor's exact analogies/metaphors with original numbers.")
    solvedExamples: Optional[str] = Field(default=None, description="Complete worked example walkthrough with concrete inputs and outputs.")


class VideoEvidenceExtraction(BaseModel):
    videoTitle: Optional[str] = None
    estimatedDurationSeconds: Optional[int] = Field(default=None, ge=0)
    detectedSubject: str = "General"
    detectedTemplate: SubjectTemplate = "general_theory"
    isEducational: bool = True
    educationalReason: str = ""
    segments: List[VideoEvidenceSegment] = Field(default_factory=list)


class ChapterGenerationPayload(BaseModel):
    objectives: List[str] = Field(
        default_factory=list,
        description="2-4 concrete learning objectives describing what the student will be able to explain or trace after this chapter. No numbering prefixes.",
    )
    prerequisites: List[str] = Field(default_factory=list, description="Foundational concepts assumed before starting this chapter. No numbering prefixes.")
    concepts: List[Concept] = Field(
        default_factory=list,
        description="Thorough teaching concepts for this chapter. Include Problem Context first, rich 2-4 sentence explanations, diagrams, connected worked example, and 1-2 misconceptions/trade-offs.",
    )
    takeaways: List[str] = Field(
        default_factory=list,
        description="1-3 chapter-level synthesis takeaways distinct from concept-level key_takeaway blocks. Do NOT prefix with numbers or bullets.",
    )
    revision: List[RevisionItem] = Field(default_factory=list, description="Distinct flashcards, key formulas, and common mistakes for the Revise tab.")
    practiceQuestions: List[PracticeQuestion] = Field(default_factory=list, description="1-3 answerable practice questions with thorough explanations.")


class BilingualConcept(Concept):
    hinglishExplanation: str = Field(
        min_length=1,
        description="2-3 natural Roman Hindi sentences explaining the intuition and why the idea matters, keeping technical terms in English.",
    )
    englishExplanation: Optional[str] = Field(
        default=None,
        description="Thorough 2-4 sentence English explanation covering what it is, why it exists, and how it works mechanically.",
    )


class BilingualPayload(ChapterGenerationPayload):
    concepts: List[BilingualConcept]


class EnglishRepair(BaseModel):
    explanations: List[str] = Field(description="One clear English translation per input, in the same order.")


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
