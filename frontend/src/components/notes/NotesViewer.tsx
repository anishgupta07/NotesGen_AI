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
  NotesFontMode,
  PracticeAttempt,
  ThemeMode,
} from '../../types';
import { getChatTitle } from '../../utils/chatTitle';
import { hasProseLoop } from '../../utils/noteQuality';
import { RepeatedText } from './RepeatedText';
import { formatSeconds } from '../../utils/formatTime';
import { DiagramBlock, VisualOutline } from '../diagrams/DiagramBlock';
import { conceptOutline, isDiagram } from '../../utils/diagram';
import { WebDiagrams } from '../diagrams/WebDiagrams';
import { ContentBlock } from './ContentBlock';
import { PracticeView } from '../study/PracticeView';
import { RevisionView } from '../study/RevisionView';
import { SourceViewer } from './SourceViewer';

export type CenterTab = 'understand' | 'revise' | 'practice' | 'source';

interface NotesViewerProps {
  chat: ChatDetail;
  onRebuild: (chat: ChatDetail) => void;
  rebuilding: boolean;
  onFlow: (conceptId: string, index?: number) => Promise<void>;
  onDiagramChange: (conceptId: string, diagram: import('../../utils/webDiagrams').WebDiagram | null) => Promise<void>;
  theme: ThemeMode;
  notesFont: NotesFontMode;
  activeTab: CenterTab;
  onChangeTab: (tab: CenterTab) => void;
  activeChapterId: string;
  onSelectChapter: (chapterId: string) => void;
  onSeekTimestamp?: (seconds: number) => void;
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
}

export const NotesViewer: React.FC<NotesViewerProps> = ({
  chat,
  onRebuild,
  rebuilding,
  onFlow,
  onDiagramChange,
  theme,
  notesFont,
  activeTab,
  onChangeTab,
  activeChapterId,
  onSelectChapter,
  onSeekTimestamp,
  onBookmarkConcept,
  onSubmitPracticeAttempt,
  onToggleUnderstood,
  understoodChapters,
  bookmarkedConceptIds,
}) => {
  const quick = chat.note_style === 'cheatsheet';
  const [chapterViewScope, setChapterViewScope] = useState<'active' | 'all'>('all');
  const legacyMarkdownComponents = useMemo<Components>(
    () => ({
      h1: ({ children }) => <h1 className="text-2xl font-serif font-bold mt-6 mb-2">{children}</h1>,
      h2: ({ children }) => <h2 className="text-xl font-serif font-bold mt-6 mb-2">{children}</h2>,
      h3: ({ children }) => <h3 className="text-lg font-serif font-semibold mt-4 mb-1.5">{children}</h3>,
      p: ({ children }) => <p className="text-sm md:text-[15px] leading-7 my-2.5">{children}</p>,
      ul: ({ children }) => <ul className="list-disc pl-5 space-y-1.5 text-sm md:text-[15px]">{children}</ul>,
      ol: ({ children }) => <ol className="list-decimal pl-5 space-y-1.5 text-sm md:text-[15px]">{children}</ol>,
      blockquote: ({ children }) => (
        <div className="my-4 p-4 rounded-xl border border-indigo-500/35 bg-indigo-500/8 text-sm italic">
          {children}
        </div>
      ),
      pre: ({ children }) => <>{children}</>,
      code: ({ children, className }) => {
        if (className === 'language-mermaid') return <DiagramBlock code={String(children)} theme={theme} />;
        if (!className) {
          return (
            <code className="px-1.5 py-0.5 rounded bg-[var(--ng-surface-alt)] text-[var(--ng-accent)] text-xs font-mono">
              {children}
            </code>
          );
        }
        return (
          <pre className="p-4 rounded-xl bg-[#1A1A1A] text-neutral-100 overflow-x-auto text-xs font-mono my-3">
            <code>{children}</code>
          </pre>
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
    if (chapterViewScope === 'active' && activeChapterId) {
      const found = chapters.filter((c) => c.id === activeChapterId);
      if (found.length > 0) return found;
    }
    return chapters;
  }, [chapters, chapterViewScope, activeChapterId]);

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
    <div className="ng-fade h-full flex flex-col bg-[var(--ng-bg)] text-[var(--ng-text)] overflow-hidden">
      {/* Top 4-Tab Bar */}
      <div className="px-4 md:px-8 pt-3 pb-2 border-b border-[var(--ng-border)] bg-[var(--ng-bg)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 bg-[var(--ng-surface-alt)] p-1 rounded-xl border border-[var(--ng-border)] overflow-x-auto max-w-full">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={activeTab === tab.id}
                onClick={() => onChangeTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-[var(--ng-surface)] text-[var(--ng-text)] shadow-2xs font-semibold'
                  : 'text-[var(--ng-muted)] hover:text-[var(--ng-text)]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {activeTab === 'understand' && chapters.length > 1 && (
          <div className="flex items-center gap-1 text-[11px] bg-[var(--ng-surface-alt)] p-1 rounded-lg border border-[var(--ng-border)]">
            <button
              type="button"
              onClick={() => setChapterViewScope('all')}
              className={`px-2.5 py-1 rounded-md cursor-pointer ${
                chapterViewScope === 'all' ? 'bg-[var(--ng-surface)] font-semibold' : 'text-[var(--ng-muted)]'
              }`}
            >
              All Chapters
            </button>
            <button
              type="button"
              onClick={() => setChapterViewScope('active')}
              className={`px-2.5 py-1 rounded-md cursor-pointer ${
                chapterViewScope === 'active' ? 'bg-[var(--ng-surface)] font-semibold' : 'text-[var(--ng-muted)]'
              }`}
            >
              Focused Chapter
            </button>
          </div>
        )}
      </div>

      {/* Main Scrollable Center Reading Area */}
      <div className={`flex-1 overflow-y-auto px-4 md:px-8 py-6 ${fontClass}`}>
        <div className="max-w-3xl mx-auto space-y-6">
          {/* Header Meta */}
          <header className="space-y-2 pb-4 border-b border-[var(--ng-border)]">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--ng-accent)]">
              <span>{chat.subject || 'General'}</span>
              <span>·</span>
              <span>{chat.note_style === 'cheatsheet' ? 'Cheat Sheet' : 'Detailed Notes'}</span>
              <span>·</span>
              <span>{languageLabels[chat.language] || 'English'}</span>
              <span>·</span>
              <span className="text-[var(--ng-muted)]">{readTimeMinutes} min read</span>
            </div>

            <h1 className="text-2xl md:text-3xl font-serif font-bold tracking-tight leading-tight text-[var(--ng-text)]">
              {getChatTitle(chat)}
            </h1>

            {structured?.source?.videoId && structured.source.rangeStart == null && (
              <div className="rounded-xl bg-[var(--ng-surface-alt)] p-3 text-sm">
                <p>These notes predate timeline checks. Some timestamps may be inaccurate.</p>
                <button type="button" disabled={rebuilding} onClick={() => onRebuild(chat)}
                  className="mt-1 cursor-pointer font-semibold text-[var(--ng-accent)] disabled:opacity-50">
                  {rebuilding ? 'Starting…' : 'Generate a new full-video copy'}
                </button>
              </div>
            )}
            {structured?.source?.rangeStart != null && structured.source.durationSeconds && (
              <p className="text-xs text-[var(--ng-muted)]">Video length · {formatSeconds(structured.source.durationSeconds)}</p>
            )}
            {!quick && chat.coverage_report?.notes && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--ng-muted)] pt-1">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--ng-surface-alt)] border border-[var(--ng-border)]">
                  <Eye className="w-3 h-3 text-[var(--ng-learning)]" />
                  {chat.coverage_report.notes}
                </span>
                {chat.source_metadata?.ingestionMethod && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--ng-surface-alt)] border border-[var(--ng-border)]">
                    <Sparkles className="w-3 h-3 text-[var(--ng-accent)]" />
                    Source: {chat.source_metadata.ingestionMethod.replace('_', ' ')}
                  </span>
                )}
              </div>
            )}
          </header>

          {activeTab === 'understand' && (
            <>
              {chapters.length > 0 ? (
                <div className="space-y-10">
                  {visibleChapters.map((ch) => {
                    const isUnderstood = understoodChapters.includes(ch.id);
                    return (
                      <section
                        key={ch.id}
                        id={`chapter-${ch.id}`}
                        className="space-y-5 scroll-mt-6"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--ng-border)]">
                          <div>
                            <button
                              type="button"
                              onClick={() => {
                                onSelectChapter(ch.id);
                                if (onSeekTimestamp) onSeekTimestamp(ch.startTime);
                              }}
                              className="inline-flex items-center gap-1 text-xs font-mono text-[var(--ng-accent)] hover:underline cursor-pointer mb-1"
                            >
                              <Clock className="w-3 h-3" />
                              {formatSeconds(ch.startTime)} – {formatSeconds(ch.endTime)}
                            </button>
                            <h2 className="text-xl md:text-2xl font-serif font-bold text-[var(--ng-text)]">
                              {ch.title}
                            </h2>
                          </div>

                          <button
                            type="button"
                            onClick={() => onToggleUnderstood(ch.id)}
                            className={`px-3 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                              isUnderstood
                                ? 'border-[var(--ng-learning)] bg-[var(--ng-learning)]/12 text-[var(--ng-learning)]'
                                : 'border-[var(--ng-border)] text-[var(--ng-muted)] hover:text-[var(--ng-text)]'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{isUnderstood ? 'Understood' : 'Mark Understood'}</span>
                          </button>
                        </div>

                        {!quick && ch.concepts.length > 0 && !ch.concepts.some(c => c.blocks.some(isDiagram)) && (
                          <VisualOutline outline={ch.concepts.length === 1 ? conceptOutline(ch.concepts[0]) : {
                            kind: 'map', title: ch.title,
                            nodes: ch.concepts.map(c => ({ label: c.title, detail: c.summary || '' })),
                          }} />
                        )}

                        {!quick && (ch.objectives.length > 0 || ch.prerequisites.length > 0) && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                            {ch.objectives.length > 0 && (
                              <div className="rounded-xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-3.5">
                                <div className="font-bold uppercase tracking-wider text-[10px] text-[var(--ng-learning)] mb-1.5">
                                  Learning Objectives
                                </div>
                                <ul className="list-disc pl-4 space-y-1 text-[var(--ng-text)]">
                                  {ch.objectives.map((o, i) => (
                                    <li key={i}>{o}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {ch.prerequisites.length > 0 && (
                              <div className="rounded-xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-3.5">
                                <div className="font-bold uppercase tracking-wider text-[10px] text-[var(--ng-muted)] mb-1.5">
                                  Prerequisites
                                </div>
                                <ul className="list-disc pl-4 space-y-1 text-[var(--ng-text)]">
                                  {ch.prerequisites.map((p, i) => (
                                    <li key={i}>{p}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="space-y-6">
                          {ch.concepts.map((concept) => {
                            const isBookmarked = bookmarkedConceptIds.has(concept.id);
                            const primaryTs = concept.sourceReferences?.[0]?.startTime ?? ch.startTime;
                            return (
                              <article
                                key={concept.id}
                                id={`concept-${concept.id}`}
                                className="space-y-2.5 scroll-mt-6"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <h3 className="text-lg font-serif font-semibold text-[var(--ng-text)]">
                                      {concept.title}
                                    </h3>
                                    {!quick && concept.summary && (hasProseLoop(concept.summary) ? <RepeatedText text={concept.summary} /> :
                                      <p className="text-sm text-[var(--ng-muted)] mt-0.5 leading-relaxed">
                                        {concept.summary}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {onSeekTimestamp && (
                                      <button
                                        type="button"
                                        onClick={() => onSeekTimestamp(primaryTs)}
                                        className="px-2 py-1 rounded-lg bg-[var(--ng-surface-alt)] border border-[var(--ng-border)] text-[11px] font-mono text-[var(--ng-accent)] hover:border-[var(--ng-accent)] cursor-pointer"
                                        title="Jump video to this concept"
                                      >
                                        {formatSeconds(primaryTs)}
                                      </button>
                                    )}
                                    <button
                                      type="button"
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
                                          ? 'border-[var(--ng-accent)] bg-[var(--ng-accent)]/10 text-[var(--ng-accent)]'
                                          : 'border-[var(--ng-border)] text-[var(--ng-muted)] hover:text-[var(--ng-accent)]'
                                      }`}
                                      title="Bookmark concept"
                                    >
                                      <BookmarkPlus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                                {!quick && chat.diagrams?.[concept.id] && <WebDiagrams key={chat.id + ':' + concept.id} title={concept.title}
                                  saved={chat.diagrams[concept.id]} onSave={diagram => onDiagramChange(concept.id, diagram)} />}
                                <div className="space-y-1">
                                  {quick && <ul className="ml-5 list-disc space-y-1.5 text-[15px] leading-6 marker:text-[var(--ng-accent)]">
                                    {recallPoints(concept).map(point => <li key={point}>{point}</li>)}
                                  </ul>}
                                  {concept.blocks.map((block, bIdx) => (!quick || block.type === 'formula') && (
                                    <ContentBlock
                                      key={bIdx}
                                      onFlow={() => onFlow(concept.id, bIdx)}
                                      block={block}
                                      concept={concept}
                                      theme={theme}
                                      onSeekTimestamp={onSeekTimestamp}
                                    />
                                  ))}
                                </div>
                              </article>
                            );
                          })}
                        </div>

                        {(!quick || !ch.concepts.length) && ch.takeaways.length > 0 && (
                          <div className="rounded-xl border border-emerald-600/30 bg-emerald-500/8 p-4">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 mb-2">
                              Chapter Key Takeaways
                            </div>
                            <ul className="list-disc pl-5 space-y-1 text-sm text-[var(--ng-text)]">
                              {ch.takeaways.map((t, tIdx) => (
                                <li key={tIdx}>{t}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              ) : (
                /* Legacy v1 Markdown Fallback */
                <article className="prose prose-sm max-w-none space-y-4 text-[var(--ng-text)]">
                  <ReactMarkdown components={legacyMarkdownComponents}>{chat.notes}</ReactMarkdown>
                </article>
              )}
            </>
          )}

          {activeTab === 'revise' && (
            <RevisionView
              chapters={chapters}
              revisionSummary={revisionSummary}
              activeChapterId={activeChapterId}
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
