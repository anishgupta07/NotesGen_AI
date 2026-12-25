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

function compareNodeOrder(a: FlowNode, b: FlowNode, originalIndex: Map<string, number>): number {
  const numA = a.label.trim().match(/^(.*?)(\d+)\s*$/);
  const numB = b.label.trim().match(/^(.*?)(\d+)\s*$/);
  if (numA && numB && numA[1].trim().toLowerCase() === numB[1].trim().toLowerCase()) {
    const diff = Number(numA[2]) - Number(numB[2]);
    if (diff !== 0) return diff;
  }
  return (originalIndex.get(a.id) ?? 0) - (originalIndex.get(b.id) ?? 0);
}

export async function layoutFlow(nodes: FlowNode[], measure: (text: string) => number) {
  const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
  const originalIndex = new Map(nodes.map((n, i) => [n.id, i]));
  const orderedNodes = [...nodes].sort((a, b) => compareNodeOrder(a, b, originalIndex));
  const ids = new Map(orderedNodes.map((n, i) => [n.id, 'node' + i]));
  const validTargets = new Set(orderedNodes.map((n) => n.id));
  const nodeById = new Map(orderedNodes.map((n) => [n.id, n]));
  const incomingTargets = new Set(orderedNodes.flatMap((n) => n.targets.filter((t) => validTargets.has(t))));
  const singleEnd = orderedNodes.filter((n) => !n.targets.some((t) => validTargets.has(t))).length === 1;

  const children = orderedNodes.map((n) => {
    const root = !incomingTargets.has(n.id);
    const hasOut = n.targets.some((t) => validTargets.has(t));
    const shared = !hasOut && orderedNodes.filter((v) => v.targets.includes(n.id)).length > 1;
    const width = root || shared ? 292 : 156;
    const title = wrapLabel(n.label, width - 20, measure);
    const detail = wrapLabel(n.detail || '', width - 20, measure);
    return {
      id: ids.get(n.id)!,
      width,
      height: 38 + 20 * title.length + 19 * detail.length,
      title,
      detail,
      tone: root ? 0 : !hasOut && (shared || singleEnd) ? 2 : 1,
    };
  });

  const edges = orderedNodes.flatMap((n, i) => {
    const sortedTargets = [...n.targets]
      .filter((t) => ids.has(t))
      .sort((ta, tb) => compareNodeOrder(nodeById.get(ta)!, nodeById.get(tb)!, originalIndex));
    return sortedTargets.map((t, j) => ({
      id: 'edge' + i + '-' + j,
      sources: [ids.get(n.id)!],
      targets: [ids.get(t)!],
    }));
  });

  const graph = await new ELK().layout<ElkNode & { children: typeof children }>({
    id: 'root',
    children,
    edges,
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.mergeEdges': 'true',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.layered.crossingMinimization.forceNodeModelOrder': 'true',
      'elk.spacing.nodeNode': '14',
      'elk.layered.spacing.nodeNodeBetweenLayers': '56',
      'elk.padding': '[top=20,left=16,bottom=20,right=16]',
    },
  });
  return graph;
}
