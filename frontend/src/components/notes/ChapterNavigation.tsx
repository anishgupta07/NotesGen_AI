import React, { useState } from 'react';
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

  const understoodCount = chapters.filter((c) => understoodChapters.includes(c.id)).length;
  const pct = chapters.length > 0 ? Math.round((understoodCount / chapters.length) * 100) : 0;

  return (
    <aside className="h-full w-full flex flex-col glass-panel border-r hairline text-[var(--text-primary)] select-none overflow-hidden">
      <div className="p-4 border-b hairline">
        <div className="flex items-center justify-between mb-2">
          <h2 className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Lecture Chapters ({chapters.length})
          </h2>
          <span className="font-mono text-xs font-semibold text-[var(--emerald)] tabular-nums">
            {pct}%
          </span>
        </div>
        <div className="text-xs text-[var(--text-body)] mb-2 tabular-nums">
          {understoodCount}/{chapters.length} understood
        </div>
        <div className="h-1.5 w-full rounded-full bg-[var(--bg-hover)] overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--emerald)] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
        {chapters.map((ch, idx) => {
          const isActive = ch.id === activeChapterId;
          const isUnderstood = understoodChapters.includes(ch.id);
          const isOpen = expanded[ch.id] ?? isActive;

          return (
            <div
              key={ch.id}
              className={`rounded-xl border transition ${
                isActive
                  ? 'bg-indigo-500/10 border-indigo-500/35'
                  : 'border-transparent hover:bg-[var(--bg-hover)]'
              }`}
            >
              <div className="flex items-start gap-2.5 p-2.5">
                <button
                  type="button"
                  onClick={() => onToggleUnderstood(ch.id)}
                  title={isUnderstood ? 'Marked as understood' : 'Mark chapter as understood'}
                  aria-label={isUnderstood ? `Unmark chapter ${idx + 1}` : `Mark chapter ${idx + 1} understood`}
                  className="mt-0.5 shrink-0 w-5 h-5 flex items-center justify-center rounded-full cursor-pointer"
                >
                  {isUnderstood ? (
                    <svg className="w-5 h-5 text-[var(--emerald)] animate-pop" viewBox="0 0 24 24">
                      <circle cx="12" cy="12" r="10" fill="currentColor" />
                      <path
                        d="M8.3 12.4l2.4 2.4 5-5.2"
                        stroke="#fff"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        fill="none"
                      />
                    </svg>
                  ) : (
                    <svg
                      className={`w-5 h-5 transition ${
                        isActive ? 'text-[var(--accent)]' : 'text-[var(--text-muted)] hover:text-[var(--accent)]'
                      }`}
                      viewBox="0 0 24 24"
                      fill="none"
                    >
                      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" opacity="0.28" />
                      <circle
                        cx="12"
                        cy="12"
                        r="9"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeDasharray="56"
                        strokeDashoffset={isActive ? 28 : 42}
                        strokeLinecap="round"
                      />
                    </svg>
                  )}
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 font-mono text-[10px]">
                    <span className={isActive ? 'text-[var(--accent)] font-semibold' : 'text-[var(--text-muted)]'}>
                      Ch {idx + 1}
                    </span>
                    <span className="text-[var(--text-muted)]">·</span>
                    <button
                      type="button"
                      onClick={() => (onSeekTimestamp ? onSeekTimestamp(ch.startTime) : onSelectChapter(ch.id))}
                      className={`hover:underline cursor-pointer ${
                        isActive ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {formatSeconds(ch.startTime)}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectChapter(ch.id);
                      setExpanded((prev) => ({ ...prev, [ch.id]: !isOpen || !isActive }));
                    }}
                    className={`w-full text-left text-xs leading-snug mt-0.5 cursor-pointer ${
                      isActive ? 'font-semibold text-[var(--text-primary)]' : 'font-medium text-[var(--text-primary)]'
                    } ${isUnderstood ? 'opacity-65' : ''}`}
                  >
                    {ch.title}
                  </button>
                </div>
              </div>

              {isOpen && ch.concepts.length > 0 && (
                <ul className="pl-10 pr-3 pb-2.5 space-y-1 text-[11px] text-[var(--text-muted)] list-disc">
                  {ch.concepts.map((concept) => (
                    <li key={concept.id}>
                      <button
                        type="button"
                        onClick={() => onSelectConcept(ch.id, concept.id)}
                        className="text-left w-full truncate hover:text-[var(--text-primary)] transition cursor-pointer"
                      >
                        {concept.title}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
};
