import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Chapter, RevisionItem } from '../../types';
import { revisionGroups } from '../../utils/study';
import { FormulaBlock } from '../notes/FormulaBlock';

interface RevisionViewProps {
  chapters: Chapter[];
  revisionSummary: RevisionItem[];
  activeChapterId: string;
}

function RevisionDetail({ item }: { item: RevisionItem }) {
  if (item.type === 'flashcard' || (item.front && item.back)) {
    return (
      <details className="group rounded-xl bg-[var(--ng-surface-alt)] px-4 py-3">
        <summary className="flex cursor-pointer items-center justify-between gap-3 font-medium">
          {item.front || item.title}
          <ChevronDown size={16} className="shrink-0 text-[var(--ng-accent)] group-open:rotate-180" />
        </summary>
        <p className="mt-2 border-t border-[var(--ng-border)] pt-2">{item.back || item.content}</p>
      </details>
    );
  }
  if (item.type === 'formula' || item.formula) {
    return <div>
      <FormulaBlock formula={item.formula || item.content} title={item.title} />
      {item.formula && item.content !== item.formula && <p>{item.content}</p>}
    </div>;
  }
  return <div className="border-l-2 border-[var(--ng-accent)] pl-3">
    <h4 className="font-semibold">{item.title}</h4>
    <p className="whitespace-pre-line">{item.content}</p>
    {!!item.rows?.length && item.headers && <div className="mt-2 overflow-x-auto">
      <table className="w-full text-left">
        <thead><tr>{item.headers.map((cell, i) => <th key={i} className="p-2">{cell}</th>)}</tr></thead>
        <tbody>{item.rows.map((row, i) => <tr key={i} className="border-t border-[var(--ng-border)]">
          {row.map((cell, j) => <td key={j} className="p-2">{cell}</td>)}
        </tr>)}</tbody>
      </table>
    </div>}
  </div>;
}

export function RevisionView({ chapters, revisionSummary, activeChapterId }: RevisionViewProps) {
  const [current, setCurrent] = useState(false);
  const [mode, setMode] = useState('Key points');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const groups = useMemo(() => revisionGroups(chapters, revisionSummary), [chapters, revisionSummary]);
  const sections = [
    { label: 'Key points', match: (r: RevisionItem) =>
      r.type !== 'flashcard' && !r.formula && r.type !== 'formula' && !(r.front && r.back) },
    { label: 'Formulas', match: (r: RevisionItem) => r.type === 'formula' || !!r.formula },
    { label: 'Flashcards', match: (r: RevisionItem) => r.type === 'flashcard' || !!(r.front && r.back) },
  ].map(({ label, match }) => {
    const content = groups.filter(g => !current || g.id === activeChapterId).map(g => ({
      ...g, points: label === 'Key points' ? g.points : [], details: g.details.filter(match),
    })).filter(g => g.points.length || g.details.length);
    return { label, content };
  }).filter(section => section.content.length);
  const selected = sections.find(s => s.label === mode) ?? sections[0];
  const ids = selected?.content.flatMap(g => g.points.map((_, i) => g.id + ':' + i)) ?? [];
  const done = ids.filter(id => checked.has(id)).length;

  return <div className="space-y-5 text-[var(--ng-text)]">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-serif text-2xl font-bold">Revision</h2>
      {activeChapterId && <select aria-label="Revision scope" value={current ? 'chapter' : 'all'}
        onChange={e => setCurrent(e.target.value === 'chapter')}
        className="rounded-lg border border-[var(--ng-border)] bg-[var(--ng-surface)] p-2 text-sm">
        <option value="all">Full lecture</option>
        <option value="chapter">Current chapter</option>
      </select>}
    </header>
    {sections.length > 1 && <div className="flex flex-wrap gap-2">
      {sections.map(s => <button key={s.label} type="button" aria-pressed={s === selected}
        onClick={() => setMode(s.label)}
        className="cursor-pointer rounded-full bg-[var(--ng-surface-alt)] px-4 py-2 text-sm aria-pressed:bg-[var(--ng-button)] aria-pressed:text-white">
        {s.label}
      </button>)}
    </div>}
    {!selected && <p className="text-sm text-[var(--ng-muted)]">No revision items in this selection.</p>}
    {ids.length > 0 && <div className="flex items-center gap-3 text-xs text-[var(--ng-muted)]">
      <progress aria-label="Points reviewed" className="h-1.5 min-w-0 flex-1 accent-[var(--ng-learning)]" max={ids.length} value={done} />
      {done} of {ids.length} reviewed
      {done > 0 && <button className="cursor-pointer text-[var(--ng-accent)]" onClick={() =>
        setChecked(prev => new Set([...prev].filter(id => !ids.includes(id))))}>Reset</button>}
    </div>}
    {selected?.content.map(group => <section key={group.id}
      className="space-y-3 rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-5 text-[15px] leading-6">
      <h3 className="font-serif text-lg font-bold">{group.title}</h3>
      {group.points.map((point, i) => {
        const id = group.id + ':' + i;
        return <label key={id} className="flex cursor-pointer items-start gap-3">
          <input type="checkbox" className="mt-1 size-4 shrink-0 accent-[var(--ng-learning)]"
            checked={checked.has(id)} onChange={() => setChecked(prev => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            })} />
          <span className={checked.has(id) ? 'text-[var(--ng-muted)]' : ''}>{point}</span>
        </label>;
      })}
      {group.details.map((item, i) => <RevisionDetail key={item.id || i} item={item} />)}
    </section>)}
  </div>;
}
