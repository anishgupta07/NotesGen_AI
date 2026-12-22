import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Circle, Clock } from 'lucide-react';
import { Chapter } from '../../types';
import { formatSeconds } from '../../utils/formatTime';

interface ChapterNavigationProps {
  chapters: Chapter[];
  activeChapterId: string;
  understoodChapters: string[];
  onSelectChapter: (chapterId: string) => void;
  onSelectConcept: (chapterId: string, conceptId: string) => void;
  onToggleUnderstood: (chapterId: string) => void;
  onSeekTimestamp?: (seconds: number) => void;
}

export const ChapterNavigation: React.FC<ChapterNavigationProps> = ({
  chapters,
  activeChapterId,
  understoodChapters,
  onSelectChapter,
  onSelectConcept,
  onToggleUnderstood,
  onSeekTimestamp,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const toggleExpand = (chapterId: string) => {
    setExpanded((prev) => ({ ...prev, [chapterId]: !(prev[chapterId] ?? chapterId === activeChapterId) }));
  };

  const understoodCount = chapters.filter((c) => understoodChapters.includes(c.id)).length;
  const pct = chapters.length > 0 ? Math.round((understoodCount / chapters.length) * 100) : 0;

  return (
    <aside className="h-full flex flex-col bg-[var(--ng-sidebar)] border-r border-[var(--ng-border)] text-[var(--ng-text)] select-none">
      <div className="px-4 py-3.5 border-b border-[var(--ng-border)]">
        <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ng-muted)]">
          Lecture Chapters ({chapters.length})
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--ng-muted)]">
          <span>
            {understoodCount}/{chapters.length} understood
          </span>
          <span className="font-mono font-semibold text-[var(--ng-learning)]">{pct}%</span>
        </div>
        <div className="mt-1.5 h-1.5 w-full rounded-full bg-[var(--ng-border)] overflow-hidden">
          <div
            className="h-full bg-[var(--ng-learning)] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
        {chapters.map((ch, idx) => {
          const isActive = ch.id === activeChapterId;
          const isUnderstood = understoodChapters.includes(ch.id);
          const isOpen = expanded[ch.id] ?? isActive;

          return (
            <div
              key={ch.id}
              className={`rounded-xl border transition ${
                isActive
                  ? 'bg-[var(--ng-surface)] border-[var(--ng-accent)]/50 shadow-2xs'
                  : 'bg-transparent border-transparent hover:bg-[var(--ng-surface-alt)]'
              }`}
            >
              <div className="flex items-start gap-1.5 p-2.5">
                <button
                  type="button"
                  onClick={() => toggleExpand(ch.id)}
                  className="mt-0.5 text-[var(--ng-muted)] hover:text-[var(--ng-text)] cursor-pointer shrink-0"
                  title="Toggle concepts"
                >
                  {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>

                <button
                  type="button"
                  onClick={() => onSelectChapter(ch.id)}
                  className="flex-1 text-left min-w-0 cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-[var(--ng-accent)] font-semibold">
                    <span>Ch {idx + 1}</span>
                    <span>·</span>
                    <span
                      onClick={(e) => {
                        if (onSeekTimestamp) {
                          e.stopPropagation();
                          onSeekTimestamp(ch.startTime);
                        }
                      }}
                      className="inline-flex items-center gap-0.5 hover:underline"
                    >
                      <Clock className="w-2.5 h-2.5" />
                      {formatSeconds(ch.startTime)}
                    </span>
                  </div>
                  <div className={`text-xs leading-snug mt-0.5 ${isActive ? 'font-semibold' : 'font-medium'}`}>
                    {ch.title}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleUnderstood(ch.id)}
                  title={isUnderstood ? 'Marked as understood' : 'Mark chapter as understood'}
                  className="mt-0.5 cursor-pointer shrink-0"
                >
                  {isUnderstood ? (
                    <CheckCircle2 className="ng-pop w-4 h-4 text-[var(--ng-learning)]" />
                  ) : (
                    <Circle className="w-4 h-4 text-[var(--ng-muted)] hover:text-[var(--ng-learning)]" />
                  )}
                </button>
              </div>

              {isOpen && ch.concepts.length > 0 && (
                <div className="pl-7 pr-2.5 pb-2 space-y-1">
                  {ch.concepts.map((concept) => (
                    <button
                      key={concept.id}
                      type="button"
                      onClick={() => onSelectConcept(ch.id, concept.id)}
                      className="w-full text-left px-2 py-1 rounded-lg text-[11px] text-[var(--ng-muted)] hover:text-[var(--ng-text)] hover:bg-[var(--ng-surface-alt)] truncate cursor-pointer block"
                    >
                      • {concept.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
};
