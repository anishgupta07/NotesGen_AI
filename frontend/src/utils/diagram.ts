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
  if (/^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|mindmap|xychart|gantt|pie|journey|timeline|architecture-beta|%%|---)/i.test(code)) return code;
  if (code && /^(?:(?:flowchart|graph) (?:TD|TB|LR|RL|BT)|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|mindmap|xychart(?:-beta)?|architecture-beta)$/i.test(kind)) return kind + '\n' + code;
  return code;
}

export function diagramLabel(source: string) {
  const kind = source.trim().split(/\s/)[0];
  switch (kind) {
    case 'classDiagram': return 'Class diagram';
    case 'sequenceDiagram': return 'Sequence diagram';
    case 'stateDiagram':
    case 'stateDiagram-v2': return 'State transitions';
    case 'erDiagram': return 'Entity relationships';
    case 'xychart':
    case 'xychart-beta': return 'Data chart';
    case 'mindmap': return 'Concept map';
    case 'architecture-beta': return 'Architecture diagram';
    default: return 'Diagram';
  }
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
  const bullets = concept.blocks.find(b => b.type === 'bullet_list' && b.items?.length)?.items;
  if (bullets) return {
    kind: 'map', title: concept.title, nodes: bullets.slice(0, 6).map(label => ({ label, detail: '' })),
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
