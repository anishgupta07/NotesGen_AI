export type ThemeMode = 'light' | 'dark';
export type NotesFontMode = 'standard' | 'handwritten';
export const languageLabels = {
  english: 'English',
  hinglish: 'Hinglish',
  bilingual: 'Hinglish + English',
} as const;
export type LanguageMode = keyof typeof languageLabels;
export type StudyStyleMode = 'detailed' | 'cheatsheet';

export type SourceAttribution = 'instructor' | 'ai_explanation' | 'ai_example' | 'transcript_quote';

export type BlockType =
  | 'heading'
  | 'paragraph'
  | 'definition'
  | 'intuition'
  | 'analogy'
  | 'example'
  | 'step_list'
  | 'bullet_list'
  | 'table'
  | 'formula'
  | 'code'
  | 'diagram'
  | 'dry_run'
  | 'observation'
  | 'warning'
  | 'key_takeaway'
  | 'comparison'
  | 'question'
  | 'solution'
  | 'source_reference';

export interface SourceReference {
  startTime: number;
  endTime: number;
  label?: string | null;
}

export type FlowRole =
  | 'client'
  | 'mobile'
  | 'user'
  | 'browser'
  | 'load_balancer'
  | 'gateway'
  | 'cdn'
  | 'server'
  | 'worker'
  | 'cache'
  | 'database'
  | 'object_storage'
  | 'queue'
  | 'lock'
  | 'security'
  | 'file'
  | 'decision'
  | 'warning'
  | 'note';

export interface FlowEdgeLabel {
  target: string;
  label: string;
}

export interface FlowNode {
  id: string;
  label: string;
  detail?: string | null;
  role?: FlowRole | null;
  group?: string | null;
  badge?: string | null;
  edgeLabels?: FlowEdgeLabel[] | Record<string, string> | null;
  targets: string[];
}

export interface ContentBlock {
  flow?: { nodes: FlowNode[]; steps: string[] } | null;
  type: BlockType;
  title?: string | null;
  content?: string | null;
  items?: string[] | null;
  headers?: string[] | null;
  rows?: string[][] | null;
  language?: string | null;
  diagramType?: string | null;
  sourceType: SourceAttribution;
  startTime?: number | null;
  endTime?: number | null;
}

export type QuestionType =
  | 'mcq'
  | 'true_false'
  | 'short_answer'
  | 'explain'
  | 'numerical'
  | 'coding'
  | 'flashcard';

export interface PracticeQuestion {
  id: string;
  type: QuestionType;
  question: string;
  options?: string[] | null;
  correctAnswer: string;
  explanation: string;
  conceptId?: string | null;
  conceptTitle?: string | null;
  timestamp?: number | null;
  difficulty: 'easy' | 'medium' | 'hard';
}

export interface RevisionItem {
  id?: string | null;
  chapterId?: string | null;
  title: string;
  type: 'summary' | 'definition' | 'intuition' | 'formula' | 'template' | 'comparison' | 'mistake' | 'flashcard' | 'checklist';
  content: string;
  front?: string | null;
  back?: string | null;
  formula?: string | null;
  headers?: string[] | null;
  rows?: string[][] | null;
}

export interface Concept {
  id: string;
  title: string;
  summary?: string | null;
  blocks: ContentBlock[];
  sourceReferences: SourceReference[];
  activeRecall: PracticeQuestion[];
}

export interface Chapter {
  id: string;
  title: string;
  startTime: number;
  endTime: number;
  objectives: string[];
  prerequisites: string[];
  concepts: Concept[];
  takeaways: string[];
  revision: RevisionItem[];
  practiceQuestions: PracticeQuestion[];
}

export interface SourceMetadata {
  type: 'youtube' | 'playlist_item' | 'upload';
  videoId?: string | null;
  url?: string | null;
  title?: string | null;
  channel?: string | null;
  durationSeconds?: number | null;
  rangeStart?: number;
  rangeEnd?: number | null;
  ingestionMethod: 'gemini_video' | 'youtube_transcript' | 'groq_whisper';
  timelineLimited?: boolean;
  timelineNote?: string | null;
}

export interface CoverageReport {
  measuredCoverageRatio: number;
  chaptersCovered: number;
  conceptsCount: number;
  instructorAnalogiesCount: number;
  sourceBackedChapters: number;
  methodology?: string;
  notes?: string | null;
  evaluation?: {
    overall_score: number;
    metrics: Record<string, number>;
    warnings: string[];
  };
}

export interface LectureDocument {
  schemaVersion: number;
  title: string;
  subject: string;
  detectedTemplate: string;
  language: string;
  source: SourceMetadata;
  chapters: Chapter[];
  revisionSummary: RevisionItem[];
  practiceBank: PracticeQuestion[];
  evidenceTranscript: string;
  coverage: CoverageReport;
}

export interface UserQuota {
  daily_generation_used: number;
  daily_generation_limit: number | null;
  waiting_jobs: number;
  daily_chat_used: number;
  daily_chat_limit: number | null;
  active_jobs: number;
  max_concurrent_jobs: number;
  max_video_duration_minutes: number;
  allow_paid_usage: boolean;
}

export interface User {
  is_owner?: boolean;
  id: string;
  name: string;
  email: string;
  theme_preference: ThemeMode;
  notes_font_preference: NotesFontMode;
  quota?: UserQuota;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface Folder {
  id: string;
  user_id: string;
  name: string;
  subject: string;
  chat_count?: number;
  created_at: string;
}

export interface Bookmark {
  id: string;
  user_id: string;
  chat_id: string;
  chat_title?: string;
  chapter_id?: string | null;
  concept_id?: string | null;
  title: string;
  note?: string | null;
  timestamp_sec?: number | null;
  created_at: string;
}

export interface PersonalNote {
  id: string;
  chat_id: string;
  chapter_id: string;
  content: string;
  updated_at: string;
}

export interface PracticeAttempt {
  id: string;
  chat_id: string;
  chat_title?: string;
  question_id: string;
  concept_id?: string | null;
  selected_answer?: string | null;
  is_correct: boolean;
  needs_revision: boolean;
  attempted_at: string;
}

export interface ChatSummary {
  id: string;
  user_id?: string;
  folder_id?: string | null;
  title: string;
  video_url: string;
  language: LanguageMode;
  note_style: StudyStyleMode;
  subject?: string;
  schema_version?: number;
  source_type?: string;
  last_chapter_id?: string | null;
  progress?: {
    understood_chapters: string[];
  };
  coverage_report?: CoverageReport | null;
  created_at: string;
  updated_at?: string;
}

export interface ChatMessage {
  id: string;
  chat_id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

export interface ChatDetail extends ChatSummary {
  diagrams?: Record<string, import('./utils/webDiagrams').WebDiagram>;
  notes: string;
  structured_notes?: LectureDocument | null;
  revision_notes?: RevisionItem[] | null;
  practice_questions?: PracticeQuestion[] | null;
  source_metadata?: SourceMetadata | null;
  transcript: string;
  messages: ChatMessage[];
  bookmarks?: Bookmark[];
  personal_notes?: PersonalNote[];
  practice_attempts?: PracticeAttempt[];
}

export type JobStatus =
  | 'WAITING'
  | 'PARTIALLY_COMPLETED'
  | 'QUEUED'
  | 'VALIDATING'
  | 'ANALYZING_VIDEO'
  | 'CHECKING_EDUCATIONAL_CONTENT'
  | 'IDENTIFYING_CHAPTERS'
  | 'GENERATING_NOTES'
  | 'VALIDATING_OUTPUT'
  | 'BUILDING_RAG_INDEX'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export interface GenerationJob {
  id: string;
  user_id: string;
  status: JobStatus;
  source_type: string;
  source_input: string;
  normalized_video_id?: string | null;
  language: string;
  note_style: string;
  current_step?: string | null;
  total_chapters?: number;
  completed_chapters?: number;
  draft?: { title: string; text: string } | null;
  partial_result?: { chapters?: Chapter[] } | null;
  metadata?: { title?: string; channel?: string; subject?: string; ingestion_method?: string } | null;
  chat_id?: string | null;
  error_message?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlaylistVideoItem {
  video_id: string;
  url: string;
  title: string;
  channel?: string | null;
  position: number;
  duration_seconds?: number | null;
}

export interface PlaylistDiscovery {
  playlist_id: string;
  title: string;
  source: string;
  videos: PlaylistVideoItem[];
}

export interface GenerateNotesRequest {
  url: string;
  language: LanguageMode;
  style: StudyStyleMode;
  timeline_mode?: 'full' | 'custom';
  start_time?: string;
  end_time?: string;
  subject_hint?: string;
  folder_id?: string;
  force_regenerate?: boolean;
}
