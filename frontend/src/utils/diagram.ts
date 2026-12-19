import type { Concept, ContentBlock } from '../types';

export function cleanDiagram(value = '') {
  return value.trim()
    .replace(/^```(?:mermaid)?\s*/i, '').replace(/\s*```$/, '')
    .replace(/^mermaid\s*\n/i, '')
    .replace(/\\n(?=\s*(?:[A-Za-z]|%%))/g, '\n').trim();
}

export function isDiagram(block: ContentBlock) {
  return block.type === 'diagram' ||
    (block.type === 'code' && block.language?.toLowerCase() === 'mermaid') ||
    /^```mermaid\s/i.test(block.content?.trim() || '');
}

export function diagramSource(block: ContentBlock) {
  const code = cleanDiagram(block.content || block.items?.join('\n') || '');
  const kind = (block.diagramType || '').trim();
  if (!code && kind.includes('\n')) return cleanDiagram(kind);
  if (/^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|mindmap|gantt|pie|journey|timeline|%%|---)/i.test(code)) return code;
  if (code && /^(?:flowchart (?:TD|TB|LR|RL|BT)|sequenceDiagram)$/i.test(kind)) return kind + '\n' + code;
  return code;
}

type Node = { label: string; detail: string };
export type Outline = { kind: 'steps' | 'map'; title: string; nodes: Node[] };

// Use only information already in this concept. Arrows imply order only for step lists.
export function conceptOutline(concept: Concept): Outline {
  const steps = concept.blocks.find(b => b.type === 'step_list' && b.items?.length)?.items;
  if (steps) return {
    kind: 'steps', title: concept.title,
    nodes: steps.map((detail, i) => ({ label: String(i + 1), detail })),
  };
  const table = concept.blocks.find(b => b.headers?.length && b.rows?.length);
  if (table?.headers && table.rows) {
    const headers = table.headers;
    const nodes = table.type === 'comparison'
      ? headers.slice(1).map((label, i) => ({
          label, detail: table.rows!.slice(0, 3).map(row => row[0] + ' · ' + row[i + 1]).join('\n'),
        }))
      : table.rows.map(row => ({
          label: row[0], detail: row.slice(1, 3).map((cell, i) => headers[i + 1] + ' · ' + cell).join('\n'),
        }));
    if (nodes.length) return { kind: 'map', title: concept.title, nodes };
  }
  const nodes = concept.blocks.filter(b => !isDiagram(b) && b.content && !['formula', 'code'].includes(b.type))
    .slice(0, 4).map(b => ({
      label: b.title || (b.type === 'paragraph' ? 'Explanation' : b.type.replace(/_/g, ' ')),
      detail: b.content!.split(/(?<=[.!?])\s+/)[0],
    }));
  if (concept.summary) nodes.unshift({ label: 'Main idea', detail: concept.summary });
  return { kind: 'map', title: concept.title, nodes };
}
