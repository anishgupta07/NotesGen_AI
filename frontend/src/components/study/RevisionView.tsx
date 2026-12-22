import React, { useMemo, useState } from 'react';
import { CheckSquare, Layers, RotateCw } from 'lucide-react';
import { Chapter, RevisionItem } from '../../types';
import { FormulaBlock } from '../notes/FormulaBlock';

interface RevisionViewProps {
  chapters: Chapter[];
  revisionSummary: RevisionItem[];
  activeChapterId: string;
}

export const RevisionView: React.FC<RevisionViewProps> = ({
  chapters,
  revisionSummary,
  activeChapterId,
}) => {
  const [scope, setScope] = useState<'all' | 'chapter'>('all');
  const [flippedCards, setFlippedCards] = useState<Record<string, boolean>>({});
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});

  const items = useMemo(() => {
    const base =
      revisionSummary.length > 0
        ? revisionSummary
        : chapters.flatMap((ch) =>
            ch.revision.map((r) => ({ ...r, chapterId: r.chapterId || ch.id }))
          );
    if (scope === 'chapter') {
      return base.filter((item) => item.chapterId === activeChapterId);
    }
    return base;
  }, [revisionSummary, chapters, scope, activeChapterId]);

  const { flashcards, formulas, summariesAndMistakes } = useMemo(() => {
    const fc: RevisionItem[] = [];
    const fm: RevisionItem[] = [];
    const other: RevisionItem[] = [];
    for (const item of items) {
      if (item.type === 'flashcard' || (item.front && item.back)) fc.push(item);
      else if (item.type === 'formula' || item.formula) fm.push(item);
      else other.push(item);
    }
    return { flashcards: fc, formulas: fm, summariesAndMistakes: other };
  }, [items]);

  const checklist = useMemo(() => {
    const targetChapters = scope === 'chapter' ? chapters.filter((c) => c.id === activeChapterId) : chapters;
    return targetChapters.flatMap((ch) => ch.takeaways.map((t, idx) => ({ id: `${ch.id}-${idx}`, text: t, chTitle: ch.title })));
  }, [chapters, scope, activeChapterId]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-serif font-bold text-[var(--ng-text)]">Rapid Revision Sheet</h2>
          <p className="text-xs text-[var(--ng-muted)]">
            Concise intuitions, formulas, common mistakes, and active-recall flashcards
          </p>
        </div>
        <div className="flex p-1 rounded-xl bg-[var(--ng-surface-alt)] border border-[var(--ng-border)] text-xs">
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`px-3 py-1 rounded-lg font-medium transition cursor-pointer ${
              scope === 'all' ? 'bg-[var(--ng-surface)] text-[var(--ng-text)] shadow-2xs' : 'text-[var(--ng-muted)]'
            }`}
          >
            Full Lecture
          </button>
          <button
            type="button"
            onClick={() => setScope('chapter')}
            className={`px-3 py-1 rounded-lg font-medium transition cursor-pointer ${
              scope === 'chapter' ? 'bg-[var(--ng-surface)] text-[var(--ng-text)] shadow-2xs' : 'text-[var(--ng-muted)]'
            }`}
          >
            Current Chapter
          </button>
        </div>
      </div>

      {/* Flashcards */}
      {flashcards.length > 0 && (
        <section className="ng-enter space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">
            <Layers className="w-3.5 h-3.5" />
            <span>Flashcards (Click to flip)</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {flashcards.map((card, idx) => {
              const key = card.id || `fc-${idx}`;
              const isFlipped = !!flippedCards[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFlippedCards((prev) => ({ ...prev, [key]: !prev[key] }))}
                  className="text-left p-4 rounded-2xl border border-purple-500/30 bg-purple-500/5 hover:border-purple-500/60 transition cursor-pointer min-h-[120px] flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">
                    <span>{isFlipped ? 'Answer' : 'Prompt'}</span>
                    <RotateCw className="w-3 h-3" />
                  </div>
                  <div className="text-sm font-medium text-[var(--ng-text)] my-2 leading-relaxed">
                    {isFlipped ? card.back || card.content : card.front || card.title}
                  </div>
                  <div className="text-[10px] text-[var(--ng-muted)]">
                    {isFlipped ? 'Click to see prompt' : 'Click to reveal answer'}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Key Formulas */}
      {formulas.length > 0 && (
        <section className="ng-enter space-y-2">
          <div className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300">
            Important Formulas
          </div>
          {formulas.map((f, idx) => (
            <div key={f.id || `fm-${idx}`}>
              <FormulaBlock formula={f.formula || f.content} title={f.title} />
              {f.formula && f.content && (
                <p className="text-xs text-[var(--ng-muted)] -mt-1 mb-2">{f.content}</p>
              )}
            </div>
          ))}
        </section>
      )}

      {/* Summaries, Definitions, Intuitions, Mistakes */}
      {summariesAndMistakes.length > 0 && (
        <section className="ng-enter space-y-2.5">
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--ng-muted)]">
            High-Yield Notes & Common Pitfalls
          </div>
          {summariesAndMistakes.map((item, idx) => (
            <div
              key={item.id || `rev-${idx}`}
              className={`rounded-xl border p-4 ${
                item.type === 'mistake'
                  ? 'border-red-500/30 bg-red-500/5'
                  : 'border-[var(--ng-border)] bg-[var(--ng-surface)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-sm font-semibold text-[var(--ng-text)]">{item.title}</span>
                <span className="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-full bg-[var(--ng-surface-alt)] text-[var(--ng-muted)]">
                  {item.type}
                </span>
              </div>
              <p className="text-sm text-[var(--ng-text)] leading-relaxed whitespace-pre-line">{item.content}</p>
            </div>
          ))}
        </section>
      )}

      {/* Final Revision Checklist */}
      {checklist.length > 0 && (
        <section className="ng-enter rounded-2xl border border-emerald-600/30 bg-emerald-500/5 p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
            <CheckSquare className="w-3.5 h-3.5" />
            <span>Final Revision Checklist</span>
          </div>
          <div className="space-y-2">
            {checklist.map((c) => (
              <label key={c.id} className="flex items-start gap-2.5 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={!!checkedItems[c.id]}
                  onChange={() => setCheckedItems((prev) => ({ ...prev, [c.id]: !prev[c.id] }))}
                  className="mt-1 accent-[var(--ng-learning)]"
                />
                <span className={checkedItems[c.id] ? 'line-through text-[var(--ng-muted)]' : 'text-[var(--ng-text)]'}>
                  {c.text}
                </span>
              </label>
            ))}
          </div>
        </section>
      )}

      {items.length === 0 && checklist.length === 0 && (
        <div className="rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-8 text-center text-sm text-[var(--ng-muted)]">
          No revision items available for this selection yet.
        </div>
      )}
    </div>
  );
};
