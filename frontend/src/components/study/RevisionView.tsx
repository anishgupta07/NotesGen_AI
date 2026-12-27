import { useEffect, useMemo, useState } from 'react';
import { Check, Eye, EyeOff, PenTool } from 'lucide-react';
import type { Chapter, ContentBlock as ContentBlockType, RevisionItem, ThemeMode } from '../../types';
import { revisionGroups } from '../../utils/study';
import { diagramSource, isDiagram } from '../../utils/diagram';
import { FlowDiagram } from '../diagrams/FlowDiagram';
import { DiagramBlock } from '../diagrams/DiagramBlock';
import { FormulaBlock } from '../notes/FormulaBlock';
import { hasProseLoop, stripListPrefix } from '../../utils/noteQuality';
import { RepeatedText } from '../notes/RepeatedText';
import { RichInlineText } from '../notes/RichInlineText';

interface RevisionViewProps {
  chapters: Chapter[];
  revisionSummary: RevisionItem[];
  activeChapterId: string;
  theme?: ThemeMode;
  onOpenBoard?: () => void;
}

function FlashcardDeck({ cards }: { cards: RevisionItem[] }) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [tags, setTags] = useState<Record<number, 'got' | 'review'>>({});
  const safeIndex = index < cards.length ? index : 0;
  const card = cards[safeIndex];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!card) return null;

  const go = (next: number) => {
    setIndex((next + cards.length) % cards.length);
    setFlipped(false);
  };

  const tagCurrent = (tag: 'got' | 'review') => {
    setTags((prev) => ({ ...prev, [safeIndex]: tag }));
    if (cards.length > 1) go(safeIndex + 1);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between text-xs font-mono text-[var(--text-muted)]">
        <span>
          Card {safeIndex + 1} of {cards.length}
          {tags[safeIndex] && (
            <span className={`ml-2 ${tags[safeIndex] === 'got' ? 'text-[var(--emerald)]' : 'text-[var(--amber)]'}`}>
              · {tags[safeIndex] === 'got' ? 'Got It' : 'Review Again'}
            </span>
          )}
        </span>
        <span>Click card or press Space to flip</span>
      </div>

      <div
        className="perspective-1000 h-64 w-full cursor-pointer select-none"
        role="button"
        tabIndex={0}
        aria-label={flipped ? 'Show question' : 'Flip flashcard to show answer'}
        onClick={() => setFlipped((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setFlipped((v) => !v);
          }
        }}
      >
        <div className={`flashcard-inner ${flipped ? 'is-flipped' : ''}`}>
          <div className="flashcard-face elevated-card rounded-2xl p-8 flex flex-col items-center justify-center text-center">
            <span className="font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-full bg-indigo-500/12 text-[var(--accent)] mb-4">
              Question
            </span>
            <h3 className="font-display text-lg sm:text-xl font-bold max-w-md text-[var(--text-primary)]">
              <RichInlineText text={card.front || card.title} allowHighlight={false} />
            </h3>
          </div>
          <div className="flashcard-face flashcard-back rounded-2xl p-8 border border-emerald-500/30 bg-emerald-500/[0.08] flex flex-col items-center justify-center text-center">
            <span className="font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-full bg-emerald-500/20 text-[var(--emerald)] mb-4">
              Answer
            </span>
            <p className="text-sm sm:text-base leading-relaxed max-w-md text-[var(--text-primary)] overflow-y-auto max-h-36">
              <RichInlineText text={card.back || card.content} allowHighlight={false} />
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => go(safeIndex - 1)}
            disabled={cards.length < 2}
            className="px-3.5 py-2 rounded-xl border hairline text-xs font-medium hover:bg-[var(--bg-hover)] disabled:opacity-40 transition cursor-pointer"
          >
            &larr; Prev
          </button>
          <button
            type="button"
            onClick={() => go(safeIndex + 1)}
            disabled={cards.length < 2}
            className="px-3.5 py-2 rounded-xl border hairline text-xs font-medium hover:bg-[var(--bg-hover)] disabled:opacity-40 transition cursor-pointer"
          >
            Next &rarr;
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => tagCurrent('review')}
            className="px-3.5 py-2 rounded-xl border border-amber-500/30 bg-amber-500/10 text-[var(--amber)] text-xs font-semibold hover:bg-amber-500/20 transition cursor-pointer"
          >
            Review Again
          </button>
          <button
            type="button"
            onClick={() => tagCurrent('got')}
            className="px-3.5 py-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-[var(--emerald)] text-xs font-semibold hover:bg-emerald-500/20 transition cursor-pointer"
          >
            Got It ✓
          </button>
        </div>
      </div>
    </div>
  );
}

function RevisionDetail({ item }: { item: RevisionItem }) {
  if (item.type === 'formula' || item.formula) {
    const cleanContent = (item.content || '').trim();
    const cleanFormula = (item.formula || '').trim();
    return (
      <div>
        <FormulaBlock formula={item.formula || item.content} title={item.title} />
        {item.formula && cleanContent && cleanContent !== cleanFormula && (
          <p className="text-sm text-[var(--text-body)] leading-relaxed">
            <RichInlineText text={item.content} allowHighlight={false} />
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="border-l-2 border-indigo-500 pl-3.5 py-0.5 space-y-1">
      <h4 className="font-display text-sm font-semibold text-[var(--text-primary)]">
        <RichInlineText text={item.title} allowHighlight={false} />
      </h4>
      {hasProseLoop(item.content) ? (
        <RepeatedText text={item.content} />
      ) : (
        <p className="text-sm text-[var(--text-body)] whitespace-pre-line leading-relaxed">
          <RichInlineText text={item.content} allowHighlight={false} />
        </p>
      )}
      {!!item.rows?.length && item.headers && (
        <div className="mt-2 overflow-x-auto rounded-xl border hairline">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--bg-subtle)]">
              <tr>
                {item.headers.map((cell, i) => (
                  <th key={i} className="p-2.5 font-display font-semibold text-[var(--text-primary)] border-b hairline">
                    <RichInlineText text={cell} allowHighlight={false} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {item.rows.map((row, i) => (
                <tr key={i} className="border-t hairline">
                  {row.map((cell, j) => (
                    <td key={j} className="p-2.5 text-[var(--text-body)]">
                      <RichInlineText text={cell} allowHighlight={false} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SketchFirstCard({
  chapter,
  block,
  theme,
  onOpenBoard,
}: {
  chapter: Chapter;
  block: ContentBlockType;
  theme: ThemeMode;
  onOpenBoard?: () => void;
}) {
  const [revealed, setRevealed] = useState(false);
  return (
    <div className="print:hidden rounded-2xl border border-indigo-500/25 bg-indigo-500/[0.04] p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
            Sketch First · Active Recall
          </div>
          <h3 className="font-display text-sm sm:text-base font-bold text-[var(--text-primary)]">
            Draw {block.title || chapter.title} from memory
          </h3>
          <p className="text-xs text-[var(--text-body)]">
            Open the whiteboard in split view and sketch the key components, flow, and bottlenecks before revealing the AI diagram.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onOpenBoard && (
            <button
              type="button"
              onClick={onOpenBoard}
              className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer icon-draw-hover"
            >
              <PenTool className="w-3.5 h-3.5" />
              Open Board
            </button>
          )}
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            className="px-3 py-1.5 rounded-lg border hairline text-xs font-medium text-[var(--text-body)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] flex items-center gap-1.5 transition cursor-pointer"
          >
            {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {revealed ? 'Hide AI Diagram' : 'Reveal AI Diagram'}
          </button>
        </div>
      </div>
      {revealed && (
        <div className="pt-2 border-t hairline">
          {block.flow ? (
            <FlowDiagram flow={block.flow} title={block.title || chapter.title} theme={theme} />
          ) : (
            <DiagramBlock code={diagramSource(block)} title={block.title || chapter.title} theme={theme} />
          )}
        </div>
      )}
    </div>
  );
}

export function RevisionView({ chapters, revisionSummary, activeChapterId, theme = 'dark', onOpenBoard }: RevisionViewProps) {
  const [current, setCurrent] = useState(false);
  const [mode, setMode] = useState('Key Points Checklist');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const groups = useMemo(() => revisionGroups(chapters, revisionSummary), [chapters, revisionSummary]);

  const recallDiagrams = useMemo(() => {
    const out: Array<{ chapter: Chapter; block: ContentBlockType }> = [];
    for (const ch of chapters) {
      if (current && ch.id !== activeChapterId) continue;
      for (const concept of ch.concepts) {
        const blk = concept.blocks.find((b) => (b.type === 'diagram' && b.flow) || (isDiagram(b) && Boolean(diagramSource(b))));
        if (blk) {
          out.push({ chapter: ch, block: blk });
          break;
        }
      }
    }
    return out;
  }, [chapters, current, activeChapterId]);

  const sections = useMemo(() => {
    const isCard = (r: RevisionItem) => r.type === 'flashcard' || Boolean(r.front && r.back);
    const isFormula = (r: RevisionItem) => !isCard(r) && (r.type === 'formula' || Boolean(r.formula));
    const defs = [
      { label: 'Key Points Checklist', match: (r: RevisionItem) => !isCard(r) && !isFormula(r) },
      { label: 'Flashcards', match: isCard },
      { label: 'Formulas', match: isFormula },
    ];
    return defs
      .map(({ label, match }) => {
        const content = groups
          .filter((g) => !current || g.id === activeChapterId)
          .map((g) => ({
            ...g,
            points: label === 'Key Points Checklist' ? g.points : [],
            details: g.details.filter(match),
          }))
          .filter((g) => g.points.length || g.details.length);
        const count =
          label === 'Flashcards'
            ? content.reduce((sum, g) => sum + g.details.length, 0)
            : content.reduce((sum, g) => sum + g.points.length + g.details.length, 0);
        return { label, content, count };
      })
      .filter((section) => section.content.length > 0);
  }, [groups, current, activeChapterId]);

  const selected = sections.find((s) => s.label === mode) ?? sections[0];
  const ids = selected?.label === 'Key Points Checklist'
    ? selected.content.flatMap((g) => g.points.map((_, i) => g.id + ':' + i))
    : [];
  const done = ids.filter((id) => checked.has(id)).length;
  const pct = ids.length ? Math.round((done / ids.length) * 100) : 0;
  const flashcards = selected?.label === 'Flashcards' ? selected.content.flatMap((g) => g.details) : [];

  return (
    <div className="space-y-6 animate-enter text-[var(--text-primary)]">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap p-1 rounded-xl border hairline bg-[var(--bg-subtle)]">
          {sections.map((s) => {
            const active = s === selected;
            return (
              <button
                key={s.label}
                type="button"
                aria-pressed={active}
                onClick={() => setMode(s.label)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'bg-indigo-500 text-white shadow-sm'
                    : 'text-[var(--text-body)] hover:text-[var(--text-primary)]'
                }`}
              >
                {s.label === 'Flashcards' ? `Flashcards (${s.count})` : s.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          {ids.length > 0 && (
            <span className="font-mono text-xs px-3 py-1 rounded-full bg-emerald-500/12 text-[var(--emerald)] border border-emerald-500/20 tabular-nums">
              {done} of {ids.length} reviewed
            </span>
          )}
          {activeChapterId && (
            <select
              aria-label="Revision scope"
              value={current ? 'chapter' : 'all'}
              onChange={(e) => setCurrent(e.target.value === 'chapter')}
              className="rounded-xl border hairline bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-500"
            >
              <option value="all">Full lecture</option>
              <option value="chapter">Current chapter</option>
            </select>
          )}
        </div>
      </header>

      {!selected && recallDiagrams.length === 0 && (
        <div className="elevated-card rounded-2xl p-8 text-center text-sm text-[var(--text-muted)]">
          No revision items in this selection.
        </div>
      )}

      {recallDiagrams.length > 0 && (
        <div className="space-y-3">
          {recallDiagrams.slice(0, current ? 1 : 2).map((item, idx) => (
            <SketchFirstCard
              key={`${item.chapter.id}-${idx}`}
              chapter={item.chapter}
              block={item.block}
              theme={theme}
              onOpenBoard={onOpenBoard}
            />
          ))}
        </div>
      )}

      {selected?.label === 'Flashcards' ? (
        <FlashcardDeck cards={flashcards} />
      ) : (
        selected && (
          <div className="elevated-card rounded-2xl p-5 space-y-6">
            {ids.length > 0 && (
              <div className="space-y-2">
                <div className="h-1.5 w-full rounded-full bg-[var(--bg-hover)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--emerald)] transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                {done > 0 && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
                      onClick={() =>
                        setChecked((prev) => new Set([...prev].filter((id) => !ids.includes(id))))
                      }
                    >
                      Reset checklist
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-6">
              {selected.content.map((group) => (
                <section key={group.id || group.title} className="space-y-2.5">
                  <h3 className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                    {group.title}
                  </h3>
                  <div className="space-y-2">
                    {group.points.map((point, i) => {
                      const id = group.id + ':' + i;
                      const isChecked = checked.has(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          role="checkbox"
                          aria-checked={isChecked}
                          onClick={() =>
                            setChecked((prev) => {
                              const next = new Set(prev);
                              if (next.has(id)) next.delete(id);
                              else next.add(id);
                              return next;
                            })
                          }
                          className="w-full flex items-start gap-3 text-left p-3 rounded-xl border hairline bg-[var(--bg-subtle)] hover:border-indigo-500/40 transition cursor-pointer"
                        >
                          <span
                            className={`mt-0.5 w-4 h-4 shrink-0 rounded-[5px] border flex items-center justify-center transition ${
                              isChecked
                                ? 'bg-[var(--emerald)] border-[var(--emerald)] text-white animate-pop'
                                : 'border-[var(--text-muted)] bg-transparent'
                            }`}
                          >
                            {isChecked && <Check className="w-3 h-3" strokeWidth={3} />}
                          </span>
                          <span
                            className={`text-sm leading-relaxed ${
                              isChecked ? 'line-through opacity-55 text-[var(--text-body)]' : 'text-[var(--text-primary)]'
                            }`}
                          >
                            <RichInlineText text={stripListPrefix(point)} allowHighlight={false} />
                          </span>
                        </button>
                      );
                    })}
                    {group.details.map((item, i) => (
                      <RevisionDetail key={item.id || i} item={item} />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </div>
        )
      )}
    </div>
  );
}
