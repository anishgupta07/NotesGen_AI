import { recallPoints } from '../../utils/study';
import { languageLabels } from '../../types';
import React, { useMemo, useState } from 'react';
import ReactMarkdown, { Components } from 'react-markdown';
import {
  BookmarkPlus,
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  HelpCircle,
  Layers,
  Sparkles,
} from 'lucide-react';
import {
  Chapter,
  ChatDetail,
  ContentBlock as ContentBlockType,
  NotesFontMode,
  PracticeAttempt,
  ThemeMode,
} from '../../types';
import { getChatTitle } from '../../utils/chatTitle';
import { hasProseLoop, normalizeTextKey, stripListPrefix } from '../../utils/noteQuality';
import { RepeatedText } from './RepeatedText';
import { formatSeconds } from '../../utils/formatTime';
import { DiagramBlock, VisualOutline } from '../diagrams/DiagramBlock';
import { conceptOutline, diagramSource, isDiagram } from '../../utils/diagram';
import { WebDiagrams } from '../diagrams/WebDiagrams';
import { ContentBlock } from './ContentBlock';
import { CodeBlock } from './CodeBlock';
import { RichInlineText } from './RichInlineText';
import type { FlowLayoutGraph } from '../../utils/flow';
import { boardStorageKey, renderBoardSnapshotDataUrl, type StoredBoard } from '../../utils/whiteboard';
import { PracticeView } from '../study/PracticeView';
import { RevisionView } from '../study/RevisionView';
import { getLectureVideoId, VideoStrip } from '../study/VideoPlayer';
import { SourceViewer } from './SourceViewer';

export type CenterTab = 'understand' | 'revise' | 'practice' | 'source';

/**
 * Fold empty-body titled card blocks (e.g. a Problem Context card holding only a timestamp)
 * into the immediately following prose/list block so heading, body, and timestamp sit inside one card.
 */
function mergeConceptBlocks(blocks: ContentBlockType[]): { block: ContentBlockType; index: number }[] {
  const merged: { block: ContentBlockType; index: number }[] = [];
  let sawEmptyDiagram = false;
  const shellTypes = new Set([
    'definition', 'observation', 'intuition', 'analogy', 'example',
    'warning', 'key_takeaway', 'solution', 'comparison',
  ]);
  const mergeTargets = new Set([
    'paragraph', 'bullet_list', 'step_list', 'definition', 'observation', 'intuition', 'example',
  ]);

  for (let i = 0; i < blocks.length; i++) {
    const curr = blocks[i];
    const currEmpty = !curr.content?.trim() && !curr.items?.length && !curr.rows?.length && !curr.flow;

    if (currEmpty && curr.title && shellTypes.has(curr.type)) {
      // Skip any intervening empty source_reference shell to find the matching prose/list body.
      let targetIdx = i + 1;
      let carrierTs = curr.startTime;
      while (
        targetIdx < blocks.length &&
        blocks[targetIdx].type === 'source_reference' &&
        !blocks[targetIdx].content?.trim()
      ) {
        carrierTs = carrierTs ?? blocks[targetIdx].startTime;
        targetIdx++;
      }
      const next = blocks[targetIdx];
      if (next && mergeTargets.has(next.type)) {
        merged.push({
          index: targetIdx,
          block: {
            ...next,
            type: curr.type,
            title: curr.title,
            sourceType: curr.sourceType !== 'instructor' ? curr.sourceType : next.sourceType,
            startTime: carrierTs ?? next.startTime,
            endTime: curr.endTime ?? next.endTime,
          },
        });
        i = targetIdx;
        continue;
      }
      // Drop unattached empty titled card shells instead of rendering blank bordered boxes.
      continue;
    }

    const next = blocks[i + 1];
    if (curr.type === 'source_reference' && currEmpty && typeof curr.startTime === 'number' && next) {
      merged.push({ index: i + 1, block: { ...next, startTime: next.startTime ?? curr.startTime } });
      i++;
      continue;
    }

    if (isDiagram(curr) && !curr.flow && !diagramSource(curr)) {
      if (sawEmptyDiagram) continue;
      sawEmptyDiagram = true;
    }

    merged.push({ index: i, block: curr });
  }
  return merged;
}

function deduplicateChapterTakeaways(chapter: Chapter): string[] {
  if (!chapter.takeaways?.length) return [];
  const existingKeys: string[] = [];
  for (const concept of chapter.concepts) {
    for (const blk of concept.blocks) {
      if (blk.type === 'key_takeaway') {
        if (blk.content?.trim()) existingKeys.push(normalizeTextKey(blk.content));
        for (const item of blk.items || []) existingKeys.push(normalizeTextKey(item));
      }
    }
  }
  return chapter.takeaways
    .map((t) => stripListPrefix(t))
    .filter((t) => {
      const k = normalizeTextKey(t);
      if (!k) return false;
      return !existingKeys.some((ek) => ek === k || (ek.length > 24 && (ek.includes(k) || k.includes(ek))));
    });
}

interface NotesViewerProps {
  chat: ChatDetail;
  onRebuild: (chat: ChatDetail) => void;
  rebuilding: boolean;
  onFlow: (conceptId: string, index?: number) => Promise<void>;
  onDiagramChange: (conceptId: string, diagram: import('../../utils/webDiagrams').WebDiagram | null) => Promise<void>;
  onEditOnBoard?: (graph: FlowLayoutGraph, title: string) => void;
  onPinToBoard?: (title: string, text: string) => void;
  onOpenBoard?: () => void;
  theme: ThemeMode;
  notesFont: NotesFontMode;
  activeTab: CenterTab;
  onChangeTab: (tab: CenterTab) => void;
  activeChapterId: string;
  onSelectChapter: (chapterId: string) => void;
  onSeekTimestamp?: (seconds: number) => void;
  onOpenPlayer?: () => void;
  currentSeconds?: number;
  onAskSection?: (prompt: string) => void;
  onBookmarkConcept: (payload: {
    chapter_id: string;
    concept_id?: string;
    title: string;
    timestamp_sec?: number;
  }) => Promise<void>;
  onSubmitPracticeAttempt: (payload: {
    question_id: string;
    concept_id?: string;
    selected_answer?: string;
    is_correct: boolean;
    needs_revision: boolean;
  }) => Promise<void>;
  onToggleUnderstood: (chapterId: string) => void;
  understoodChapters: string[];
  bookmarkedConceptIds: Set<string>;
  printMode?: { active: boolean; chapterOnly: boolean; chapterPageBreak: boolean } | null;
}

export const NotesViewer: React.FC<NotesViewerProps> = ({
  chat,
  onRebuild,
  rebuilding,
  onFlow,
  onDiagramChange,
  onEditOnBoard,
  onPinToBoard,
  onOpenBoard,
  theme,
  notesFont,
  activeTab,
  onChangeTab,
  activeChapterId,
  onSelectChapter,
  onSeekTimestamp,
  onOpenPlayer,
  currentSeconds = 0,
  onAskSection,
  onBookmarkConcept,
  onSubmitPracticeAttempt,
  onToggleUnderstood,
  understoodChapters,
  bookmarkedConceptIds,
  printMode = null,
}) => {
  const quick = chat.note_style === 'cheatsheet';
  const [chapterViewScope, setChapterViewScope] = useState<'active' | 'all'>('all');
  const [fallbackOwners, setFallbackOwners] = useState<Record<string, number>>({});
  const hasVideo = Boolean(getLectureVideoId(chat));

  const legacyMarkdownComponents = useMemo<Components>(
    () => ({
      h1: ({ children }) => <h1 className="text-2xl font-display font-bold mt-6 mb-2">{children}</h1>,
      h2: ({ children }) => <h2 className="text-xl font-display font-bold mt-6 mb-2">{children}</h2>,
      h3: ({ children }) => <h3 className="text-lg font-display font-semibold mt-4 mb-1.5">{children}</h3>,
      p: ({ children }) => <p className="max-w-[65ch] text-[15px] leading-[1.75] text-[var(--text-body)] my-2.5">{children}</p>,
      ul: ({ children }) => <ul className="list-disc pl-5 space-y-1.5 text-[15px] leading-[1.7] text-[var(--text-body)]">{children}</ul>,
      ol: ({ children }) => <ol className="list-decimal pl-5 space-y-1.5 text-[15px] leading-[1.7] text-[var(--text-body)]">{children}</ol>,
      blockquote: ({ children }) => (
        <div className="my-4 p-4 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] text-sm text-[var(--text-body)]">
          {children}
        </div>
      ),
      pre: ({ children }) => <>{children}</>,
      code: ({ children, className }) => {
        if (className === 'language-mermaid') return <DiagramBlock code={String(children)} theme={theme} />;
        if (!className) {
          return (
            <code className="px-1.5 py-0.5 rounded bg-indigo-500/12 text-[var(--accent)] text-xs font-mono">
              {children}
            </code>
          );
        }
        return (
          <CodeBlock
            code={String(children).replace(/\n$/, '')}
            language={className?.replace(/^language-/, '') || null}
          />
        );
      },
    }),
    [theme]
  );

  const structured = chat.structured_notes;
  const chapters: Chapter[] = useMemo(() => structured?.chapters || [], [structured]);
  const revisionSummary = useMemo(
    () => structured?.revisionSummary || chat.revision_notes || [],
    [structured, chat.revision_notes]
  );
  const practiceBank = useMemo(
    () => structured?.practiceBank || chat.practice_questions || [],
    [structured, chat.practice_questions]
  );
  const attempts: PracticeAttempt[] = chat.practice_attempts || [];

  const visibleChapters = useMemo(() => {
    const scope = printMode?.active ? (printMode.chapterOnly ? 'active' : 'all') : chapterViewScope;
    if (scope === 'active' && activeChapterId) {
      const found = chapters.filter((c) => c.id === activeChapterId);
      if (found.length > 0) return found;
    }
    return chapters;
  }, [chapters, chapterViewScope, activeChapterId, printMode]);

  const readTimeMinutes = useMemo(() => {
    const words = (chat.notes || '').split(/\s+/).length;
    return Math.max(2, Math.ceil(words / 160));
  }, [chat.notes]);

  const tabs: { id: CenterTab; label: string; icon: React.ReactNode }[] = [
    { id: 'understand', label: 'Understand', icon: <BookOpen className="w-3.5 h-3.5" /> },
    { id: 'revise', label: 'Revise', icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 'practice', label: `Practice (${practiceBank.length})`, icon: <HelpCircle className="w-3.5 h-3.5" /> },
    { id: 'source', label: 'Source', icon: <FileText className="w-3.5 h-3.5" /> },
  ];

  const fontClass = notesFont === 'handwritten' ? 'font-handwritten text-[17px]' : '';

  return (
    <div className="ng-fade h-full flex flex-col bg-transparent text-[var(--text-primary)] overflow-hidden">
      <div id="ws-main-scroll" className={`flex-1 overflow-y-auto overscroll-y-contain ${fontClass}`}>
        <div className="max-w-3xl mx-auto px-4 sm:px-8 py-6 sm:py-8 pb-[calc(8rem+env(safe-area-inset-bottom))]">
          {/* Single-Line Segmented Mode Tabs */}
          <div className="print:hidden flex items-center justify-between flex-wrap gap-3 mb-7">
            <div
              className="inline-flex p-1 rounded-xl border hairline bg-[var(--bg-subtle)] overflow-x-auto max-w-full"
              role="tablist"
              aria-label="Workspace view mode"
            >
              {tabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onChangeTab(tab.id)}
                    className={`px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-indigo-500 text-white shadow-sm'
                        : 'text-[var(--text-body)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              {activeTab === 'understand' && chapters.length > 1 && (
                <div className="inline-flex items-center gap-0.5 text-[11px] bg-[var(--bg-subtle)] p-0.5 rounded-lg border hairline">
                  <button
                    type="button"
                    onClick={() => setChapterViewScope('all')}
                    className={`px-2 py-1 rounded-md cursor-pointer transition ${
                      chapterViewScope === 'all'
                        ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setChapterViewScope('active')}
                    className={`px-2 py-1 rounded-md cursor-pointer transition ${
                      chapterViewScope === 'active'
                        ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    Focused
                  </button>
                </div>
              )}
              <span className="font-mono text-[11px] text-[var(--text-muted)]">{readTimeMinutes} min read</span>
            </div>
          </div>

          {/* Lecture Header */}
          <header className="mb-7 space-y-4">
            <div>
              <div className="font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--accent)] mb-2">
                {chat.subject || 'General'} &middot; {quick ? 'Cheat Sheet' : 'Detailed Notes'} &middot;{' '}
                {languageLabels[chat.language] || 'English'}
              </div>

              <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight leading-tight text-[var(--text-primary)]">
                {getChatTitle(chat)}
              </h1>
            </div>

            {hasVideo && onOpenPlayer && (
              <VideoStrip chat={chat} currentSeconds={currentSeconds} onOpenPlayer={onOpenPlayer} />
            )}

            {structured?.source?.videoId && structured.source.rangeStart == null && (
              <div className="print:hidden rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3 text-xs text-[var(--text-body)]">
                <p>These notes predate timeline checks. Some timestamps may be inaccurate.</p>
                <button
                  type="button"
                  disabled={rebuilding}
                  onClick={() => onRebuild(chat)}
                  className="mt-1 cursor-pointer font-semibold text-[var(--accent)] disabled:opacity-50 hover:underline"
                >
                  {rebuilding ? 'Starting…' : 'Generate a new full-video copy'}
                </button>
              </div>
            )}

            {!quick && (chat.coverage_report?.notes || chat.source_metadata?.ingestionMethod) && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[var(--text-muted)]">
                {chat.coverage_report?.notes && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] border hairline">
                    <Eye className="w-3 h-3 text-[var(--emerald)]" />
                    {chat.coverage_report.notes}
                  </span>
                )}
                {chat.source_metadata?.ingestionMethod && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] border hairline">
                    <Sparkles className="w-3 h-3 text-[var(--accent)]" />
                    {chat.source_metadata.ingestionMethod.replace('_', ' ')}
                  </span>
                )}
              </div>
            )}
          </header>

          {activeTab === 'understand' && (
            <div className="animate-enter">
              {chapters.length > 0 ? (
                <div className="space-y-12">
                  {visibleChapters.map((ch, chIdx) => {
                    const isUnderstood = understoodChapters.includes(ch.id);
                    const chTitleKey = normalizeTextKey(ch.title);
                    const uniqueTakeaways = (!quick || !ch.concepts.length) ? deduplicateChapterTakeaways(ch) : [];

                    return (
                      <section
                        key={ch.id}
                        id={`chapter-${ch.id}`}
                        className={`space-y-6 scroll-mt-8 ${
                          chIdx > 0
                            ? printMode?.active && printMode.chapterPageBreak
                              ? 'ng-chapter-break pt-4'
                              : 'pt-8 border-t hairline'
                            : ''
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <button
                              type="button"
                              onClick={() => {
                                onSelectChapter(ch.id);
                                if (onSeekTimestamp) onSeekTimestamp(ch.startTime);
                              }}
                              className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--accent)] font-semibold hover:underline cursor-pointer mb-1.5"
                            >
                              <span>Ch {chIdx + 1}</span>
                              <span>&middot;</span>
                              <Clock className="w-3 h-3" />
                              {formatSeconds(ch.startTime)} – {formatSeconds(ch.endTime)}
                            </button>
                            <h2 className="font-display text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
                              {ch.title}
                            </h2>
                          </div>

                          <div className="print:hidden flex items-center gap-1.5">
                            {onAskSection && (
                              <button
                                type="button"
                                onClick={() => onAskSection(`Explain "${ch.title}" in simple terms.`)}
                                className="px-2.5 py-1.5 rounded-lg border hairline hover:border-indigo-500/40 hover:bg-indigo-500/10 text-xs font-medium text-[var(--text-body)] hover:text-[var(--accent)] transition cursor-pointer"
                              >
                                Ask AI
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onToggleUnderstood(ch.id)}
                              className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                                isUnderstood
                                  ? 'border-emerald-500/35 bg-emerald-500/12 text-[var(--emerald)]'
                                  : 'hairline text-[var(--text-body)] hover:border-emerald-500/40 hover:text-[var(--emerald)]'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{isUnderstood ? 'Understood' : 'Mark Understood'}</span>
                            </button>
                          </div>
                        </div>

                        {!quick && ch.concepts.length > 0 && !ch.concepts.some((c) => c.blocks.some(isDiagram)) && (
                          <VisualOutline
                            outline={
                              ch.concepts.length === 1
                                ? conceptOutline(ch.concepts[0])
                                : {
                                    kind: 'map',
                                    title: ch.title,
                                    nodes: ch.concepts.map((c) => ({ label: c.title, detail: c.summary || '' })),
                                  }
                            }
                          />
                        )}

                        {!quick && (ch.objectives.length > 0 || ch.prerequisites.length > 0) && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                            {ch.objectives.length > 0 && (
                              <div className="rounded-xl border hairline bg-[var(--bg-subtle)] p-4">
                                <div className="font-mono font-semibold uppercase tracking-wider text-[10px] text-[var(--emerald)] mb-2">
                                  Learning Objectives
                                </div>
                                <ul className="list-disc pl-4 space-y-1 text-[var(--text-body)] leading-relaxed">
                                  {ch.objectives.map((o, i) => (
                                    <li key={i}><RichInlineText text={stripListPrefix(o)} allowHighlight={!quick} /></li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {ch.prerequisites.length > 0 && (
                              <div className="rounded-xl border hairline bg-[var(--bg-subtle)] p-4">
                                <div className="font-mono font-semibold uppercase tracking-wider text-[10px] text-[var(--text-muted)] mb-2">
                                  Prerequisites
                                </div>
                                <ul className="list-disc pl-4 space-y-1 text-[var(--text-body)] leading-relaxed">
                                  {ch.prerequisites.map((p, i) => (
                                    <li key={i}><RichInlineText text={stripListPrefix(p)} allowHighlight={!quick} /></li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="space-y-7">
                          {ch.concepts.map((concept, cIdx) => {
                            const isBookmarked = bookmarkedConceptIds.has(concept.id);
                            const primaryTs = concept.sourceReferences?.[0]?.startTime ?? ch.startTime;
                            const duplicatesChapterTitle =
                              cIdx === 0 && normalizeTextKey(concept.title) === chTitleKey;
                            const showConceptTs = primaryTs !== ch.startTime;
                            const mergedBlocks = mergeConceptBlocks(concept.blocks);
                            const hasVisibleStepList = mergedBlocks.some(
                              ({ block }) => block.type === 'step_list' && Boolean(block.items?.length)
                            );
                            const fallbackOwner = fallbackOwners[concept.id];
                            const suppressSec = duplicatesChapterTitle || !showConceptTs ? ch.startTime : primaryTs;

                            return (
                              <article
                                key={concept.id}
                                id={`concept-${concept.id}`}
                                className="group space-y-3 scroll-mt-8"
                              >
                                {duplicatesChapterTitle ? (
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0 flex-1">
                                      {!quick && concept.summary && (
                                        hasProseLoop(concept.summary) ? (
                                          <RepeatedText text={concept.summary} />
                                        ) : (
                                          <p className="max-w-[65ch] text-[15px] text-[var(--text-body)] leading-[1.75]">
                                            <RichInlineText text={concept.summary} />
                                          </p>
                                        )
                                      )}
                                    </div>
                                    <button
                                      type="button"
                                      aria-pressed={isBookmarked}
                                      onClick={() =>
                                        onBookmarkConcept({
                                          chapter_id: ch.id,
                                          concept_id: concept.id,
                                          title: concept.title,
                                          timestamp_sec: primaryTs,
                                        })
                                      }
                                      className={`print:hidden p-1.5 rounded-lg border transition cursor-pointer shrink-0 ${
                                        isBookmarked
                                          ? 'border-emerald-500/40 bg-emerald-500/12 text-[var(--emerald)]'
                                          : 'hairline text-[var(--text-muted)] hover:text-[var(--emerald)] hover:border-emerald-500/35'
                                      }`}
                                      title={isBookmarked ? 'Remove bookmark' : 'Bookmark concept'}
                                      aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark concept'}
                                    >
                                      <BookmarkPlus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                      <h3 className="font-display text-lg font-bold text-[var(--text-primary)]">
                                        {concept.title}
                                      </h3>
                                      {!quick && concept.summary && (
                                        hasProseLoop(concept.summary) ? (
                                          <RepeatedText text={concept.summary} />
                                        ) : (
                                          <p className="max-w-[65ch] text-[15px] text-[var(--text-body)] mt-1 leading-[1.75]">
                                            <RichInlineText text={concept.summary} />
                                          </p>
                                        )
                                      )}
                                    </div>
                                    <div className="print:hidden flex items-center gap-1.5 shrink-0">
                                      {showConceptTs && onSeekTimestamp && (
                                        <button
                                          type="button"
                                          onClick={() => onSeekTimestamp(primaryTs)}
                                          className="px-2 py-1 rounded-md bg-indigo-500/12 text-[11px] font-mono text-[var(--accent)] hover:bg-indigo-500/20 cursor-pointer transition"
                                          title="Jump video to this concept"
                                        >
                                          {formatSeconds(primaryTs)}
                                        </button>
                                      )}
                                      {onAskSection && (
                                        <button
                                          type="button"
                                          onClick={() => onAskSection(`Walk me through "${concept.title}".`)}
                                          className="px-2 py-1 rounded-md text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] opacity-70 group-hover:opacity-100 transition cursor-pointer"
                                        >
                                          Ask AI
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        aria-pressed={isBookmarked}
                                        onClick={() =>
                                          onBookmarkConcept({
                                            chapter_id: ch.id,
                                            concept_id: concept.id,
                                            title: concept.title,
                                            timestamp_sec: primaryTs,
                                          })
                                        }
                                        className={`p-1.5 rounded-lg border transition cursor-pointer ${
                                          isBookmarked
                                            ? 'border-emerald-500/40 bg-emerald-500/12 text-[var(--emerald)]'
                                            : 'hairline text-[var(--text-muted)] hover:text-[var(--emerald)] hover:border-emerald-500/35'
                                        }`}
                                        title={isBookmarked ? 'Remove bookmark' : 'Bookmark concept'}
                                        aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark concept'}
                                      >
                                        <BookmarkPlus className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {!quick && chat.diagrams?.[concept.id] && (
                                  <WebDiagrams
                                    key={chat.id + ':' + concept.id}
                                    title={concept.title}
                                    saved={chat.diagrams[concept.id]}
                                    onSave={(diagram) => onDiagramChange(concept.id, diagram)}
                                  />
                                )}

                                <div className="space-y-2.5">
                                  {quick && (
                                    <ul className="ml-5 list-disc space-y-1.5 text-[15px] leading-[1.7] text-[var(--text-body)] marker:text-[var(--accent)]">
                                      {recallPoints(concept).map((point, idx) => (
                                        <li key={idx}><RichInlineText text={stripListPrefix(point)} allowHighlight={false} /></li>
                                      ))}
                                    </ul>
                                  )}
                                  {mergedBlocks.map(
                                    ({ block, index }, bIdx) =>
                                      (!quick || block.type === 'formula') && (
                                        <ContentBlock
                                          key={bIdx}
                                          onFlow={() => onFlow(concept.id, index)}
                                          onEditOnBoard={onEditOnBoard}
                                          onPinToBoard={onPinToBoard}
                                          block={block}
                                          concept={concept}
                                          theme={theme}
                                          onSeekTimestamp={onSeekTimestamp}
                                          suppressTimestampSec={suppressSec}
                                          suppressDiagramFallback={
                                            hasVisibleStepList ||
                                            (fallbackOwner !== undefined && fallbackOwner !== index)
                                          }
                                          onDiagramFallback={() => {
                                            if (hasVisibleStepList) return;
                                            setFallbackOwners((prev) =>
                                              prev[concept.id] !== undefined ? prev : { ...prev, [concept.id]: index }
                                            );
                                          }}
                                        />
                                      )
                                  )}
                                </div>
                              </article>
                            );
                          })}
                        </div>

                        {uniqueTakeaways.length > 0 && (
                          <div className="ng-print-card rounded-xl border border-emerald-500/20 border-l-4 border-l-emerald-500 bg-emerald-500/[0.06] px-5 py-4">
                            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--emerald)] mb-2">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Chapter Key Takeaways</span>
                            </div>
                            <ul className="list-disc pl-5 space-y-1 text-sm leading-relaxed text-[var(--text-primary)]">
                              {uniqueTakeaways.map((t, tIdx) => (
                                <li key={tIdx}><RichInlineText text={t} allowHighlight={!quick} /></li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {printMode?.active && (() => {
                          try {
                            const raw = localStorage.getItem(boardStorageKey(chat.id, 'chapter', ch.id));
                            if (!raw) return null;
                            const parsed = JSON.parse(raw) as Partial<StoredBoard>;
                            if (!Array.isArray(parsed.elements) || !parsed.elements.length) return null;
                            const url = renderBoardSnapshotDataUrl(parsed.elements, parsed.bg || 'dots', 'light', 1200);
                            if (!url) return null;
                            return (
                              <figure className="ng-print-card rounded-xl border hairline bg-[#FAF9F6] p-3 space-y-2">
                                <figcaption className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                                  Your Whiteboard Sketch · Ch {chIdx + 1}
                                </figcaption>
                                <img src={url} alt={`Whiteboard sketch for ${ch.title}`} className="w-full h-auto rounded-lg" />
                              </figure>
                            );
                          } catch {
                            return null;
                          }
                        })()}
                      </section>
                    );
                  })}
                </div>
              ) : (
                <article className="space-y-4 text-[var(--text-body)]">
                  <ReactMarkdown components={legacyMarkdownComponents}>{chat.notes}</ReactMarkdown>
                </article>
              )}
            </div>
          )}

          {activeTab === 'revise' && (
            <RevisionView
              chapters={chapters}
              revisionSummary={revisionSummary}
              activeChapterId={activeChapterId}
              theme={theme}
              onOpenBoard={onOpenBoard}
            />
          )}

          {activeTab === 'practice' && (
            <PracticeView
              questions={practiceBank}
              attempts={attempts}
              onSubmitAttempt={onSubmitPracticeAttempt}
              onSeekTimestamp={onSeekTimestamp}
            />
          )}

          {activeTab === 'source' && (
            <SourceViewer
              transcript={chat.transcript}
              sourceMeta={chat.source_metadata}
              onSeekTimestamp={onSeekTimestamp}
            />
          )}
        </div>
      </div>
    </div>
  );
};
