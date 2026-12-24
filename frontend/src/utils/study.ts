import type { Chapter, Concept, RevisionItem } from '../types';

function unique(lines: string[]) {
  const seen = new Set<string>();
  return lines.map(line => line.trim()).filter(line => {
    const key = line.replace(/\s+/g, ' ').replace(/[.!]+$/, '').toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Older saved cheat sheets may contain full lesson blocks.
export function recallPoints(concept: Concept) {
  const points = concept.blocks.flatMap(block => {
    if (block.type === 'bullet_list' || block.type === 'step_list') return block.items ?? [];
    if (['intuition', 'definition', 'key_takeaway', 'paragraph', 'warning'].includes(block.type)) {
      return block.content ? [block.content] : [];
    }
    return [];
  });
  const lines = unique([...points, concept.summary || '']);
  if (lines.length) return lines.slice(0, 4);
  const fallback = concept.blocks.find(b => ['example', 'analogy', 'solution', 'observation'].includes(b.type));
  return fallback?.content ? [fallback.content] : [];
}

export function revisionGroups(chapters: Chapter[], summary: RevisionItem[]) {
  const items = summary.length ? summary : chapters.flatMap(ch =>
    ch.revision.map(item => ({ ...item, chapterId: item.chapterId || ch.id })));
  const groups = chapters.map(ch => ({ id: ch.id, title: ch.title, takeaways: ch.takeaways }));
  const known = new Set(groups.map(group => group.id));
  if (items.some(item => !known.has(item.chapterId || ''))) {
    groups.push({ id: '', title: 'Lecture overview', takeaways: [] });
  }
  return groups.map(group => {
    const entries = items.filter(item => (known.has(item.chapterId || '') ? item.chapterId : '') === group.id);
    const lines = entries.filter(item => item.type === 'summary' || item.type === 'checklist')
      .flatMap(item => item.content.split(/\s*[•\u0007]\s*|\n/));
    const points = unique([...group.takeaways, ...lines]);
    const details = entries.filter(item => !['summary', 'checklist'].includes(item.type));
    return { ...group, points, details };
  }).filter(group => group.points.length || group.details.length);
}
