import type { ElkNode } from 'elkjs/lib/elk-api';
import type { FlowNode } from '../types';

export function wrapLabel(text: string, width: number, measure: (value: string) => number) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    if (line && measure(line + ' ' + word) > width) {
      lines.push(line);
      line = '';
    }
    if (line) line += ' ';
    for (const char of word) {
      if (line && measure(line + char) > width) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function layoutFlow(nodes: FlowNode[], measure: (text: string) => number) {
  const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
  const ids = new Map(nodes.map((n, i) => [n.id, 'node' + i]));
  const targets = new Set(nodes.flatMap(n => n.targets));
  const singleEnd = nodes.filter(n => !n.targets.length).length === 1;
  const children = nodes.map(n => {
    const root = !targets.has(n.id);
    const shared = !n.targets.length && nodes.filter(v => v.targets.includes(n.id)).length > 1;
    const width = root || shared ? 292 : 156;
    const title = wrapLabel(n.label, width - 20, measure);
    const detail = wrapLabel(n.detail || '', width - 20, measure);
    return { id: ids.get(n.id)!, width, height: 38 + 20 * title.length + 19 * detail.length,
      title, detail, tone: root ? 0 : !n.targets.length && (shared || singleEnd) ? 2 : 1 };
  });
  const edges = nodes.flatMap((n, i) => n.targets.map((t, j) => ({
    id: 'edge' + i + '-' + j, sources: [ids.get(n.id)!], targets: [ids.get(t)!],
  })));
  const graph = await new ELK().layout<ElkNode & { children: typeof children }>({
    id: 'root', children, edges,
    layoutOptions: {
      'elk.algorithm': 'layered', 'elk.direction': 'DOWN', 'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.mergeEdges': 'true', 'elk.spacing.nodeNode': '14',
      'elk.layered.spacing.nodeNodeBetweenLayers': '56', 'elk.padding': '[top=20,left=16,bottom=20,right=16]',
    },
  });
  return graph;
}
