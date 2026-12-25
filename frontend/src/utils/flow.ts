import type { ElkEdgeSection, ElkNode } from 'elkjs/lib/elk-api';
import type { FlowNode, FlowRole } from '../types';
import { inferFlowRole, stableSeed } from './flowTheme.ts';
import { stripInlineMarkup } from './noteQuality.ts';

export function wrapLabel(text: string, width: number, measure: (value: string) => number) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    if (!word) continue;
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

export interface FlowLayoutNode {
  id: string;
  rawId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string[];
  detail: string[];
  tone: number;
  role: FlowRole;
  badge?: string | null;
  group?: string | null;
  seed: number;
}

export interface FlowLayoutEdge {
  id: string;
  sources: string[];
  targets: string[];
  label?: string;
  sections?: ElkEdgeSection[];
}

export interface FlowLayoutGroup {
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  seed: number;
}

export interface FlowLayoutGraph {
  width: number;
  height: number;
  children: FlowLayoutNode[];
  edges: FlowLayoutEdge[];
  groups: FlowLayoutGroup[];
}

function getEdgeLabel(node: FlowNode, targetId: string): string {
  const labels = node.edgeLabels;
  if (!labels) return '';
  if (Array.isArray(labels)) {
    return stripInlineMarkup(labels.find((item) => item.target === targetId)?.label?.trim() || '');
  }
  return stripInlineMarkup(labels[targetId]?.trim() || '');
}

function hasAnyEdgeLabel(nodes: FlowNode[]): boolean {
  return nodes.some((n) => {
    const labels = n.edgeLabels;
    if (!labels) return false;
    return Array.isArray(labels) ? labels.some((item) => Boolean(item?.label?.trim())) : Object.values(labels).some(Boolean);
  });
}

export async function layoutFlow(nodes: FlowNode[], measure: (text: string) => number): Promise<FlowLayoutGraph> {
  const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
  const originalIndex = new Map(nodes.map((n, i) => [n.id, i]));
  const orderedNodes = [...nodes].sort((a, b) => compareNodeOrder(a, b, originalIndex));
  const ids = new Map(orderedNodes.map((n, i) => [n.id, 'node' + i]));
  const validTargets = new Set(orderedNodes.map((n) => n.id));
  const nodeById = new Map(orderedNodes.map((n) => [n.id, n]));
  const incomingTargets = new Set(orderedNodes.flatMap((n) => n.targets.filter((t) => validTargets.has(t))));
  const singleEnd = orderedNodes.filter((n) => !n.targets.some((t) => validTargets.has(t))).length === 1;
  const hasEdgeLabels = hasAnyEdgeLabel(orderedNodes);

  const children = orderedNodes.map((n) => {
    const root = !incomingTargets.has(n.id);
    const hasOut = n.targets.some((t) => validTargets.has(t));
    const shared = !hasOut && orderedNodes.filter((v) => v.targets.includes(n.id)).length > 1;
    const role = inferFlowRole(n.label, n.role);
    const cleanLabel = stripInlineMarkup(n.label);
    const badge = n.badge?.trim() ? stripInlineMarkup(n.badge.trim()) : null;
    const rawDetail = n.detail?.trim() ? stripInlineMarkup(n.detail.trim()) : '';
    const hasDetail = Boolean(rawDetail);
    const width = root || shared ? 304 : hasBadgeOrDetail(badge, rawDetail) ? 196 : 172;
    const textWidth = width - 48; // Leave room for role icon chip + horizontal breathing room.
    const title = wrapLabel(cleanLabel, textWidth, measure);
    const detail = hasDetail ? wrapLabel(rawDetail, width - 28, (t) => measure(t) * 0.85) : [];
    const headerExtra = badge ? 20 : 0;
    const dbExtra = role === 'database' ? 14 : 0;
    const height = Math.max(58, 30 + headerExtra + dbExtra + 20 * title.length + 17 * detail.length);

    return {
      id: ids.get(n.id)!,
      rawId: n.id,
      width,
      height,
      title,
      detail,
      tone: root ? 0 : !hasOut && (shared || singleEnd) ? 2 : 1,
      role,
      badge,
      group: n.group?.trim() ? stripInlineMarkup(n.group.trim()) : null,
      seed: stableSeed(n.id + ':' + cleanLabel),
    };
  });

  const edgeLabelsById = new Map<string, string>();
  const edges = orderedNodes.flatMap((n, i) => {
    const sortedTargets = [...n.targets]
      .filter((t) => ids.has(t))
      .sort((ta, tb) => compareNodeOrder(nodeById.get(ta)!, nodeById.get(tb)!, originalIndex));
    return sortedTargets.map((t, j) => {
      const id = 'edge' + i + '-' + j;
      const edgeLabel = getEdgeLabel(n, t);
      if (edgeLabel) edgeLabelsById.set(id, edgeLabel);
      return {
        id,
        sources: [ids.get(n.id)!],
        targets: [ids.get(t)!],
      };
    });
  });

  const hasGroups = children.some((c) => Boolean(c.group));
  const layout = await new ELK().layout<ElkNode & { children: typeof children }>({
    id: 'root',
    children,
    edges,
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.mergeEdges': hasEdgeLabels ? 'false' : 'true',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.layered.crossingMinimization.forceNodeModelOrder': 'true',
      'elk.spacing.nodeNode': hasGroups ? '34' : '22',
      'elk.layered.spacing.nodeNodeBetweenLayers': hasEdgeLabels ? '82' : hasGroups ? '74' : '64',
      'elk.padding': hasGroups
        ? '[top=54,left=46,bottom=42,right=46]'
        : '[top=32,left=32,bottom=32,right=32]',
    },
  });

  const positioned = (layout.children || []).map((c) => ({
    ...c,
    x: c.x ?? 0,
    y: c.y ?? 0,
  }));

  // Build dashed group zone rectangles around nodes sharing the same group label.
  const groupBuckets = new Map<string, typeof positioned>();
  for (const node of positioned) {
    if (!node.group) continue;
    const bucket = groupBuckets.get(node.group) || [];
    bucket.push(node);
    groupBuckets.set(node.group, bucket);
  }

  const groups: FlowLayoutGroup[] = [];
  for (const [label, members] of groupBuckets.entries()) {
    const minX = Math.min(...members.map((m) => m.x));
    const minY = Math.min(...members.map((m) => m.y));
    const maxX = Math.max(...members.map((m) => m.x + m.width));
    const maxY = Math.max(...members.map((m) => m.y + m.height));
    groups.push({
      label,
      x: minX - 18,
      y: minY - 30,
      width: maxX - minX + 36,
      height: maxY - minY + 46,
      seed: stableSeed('group:' + label),
    });
  }

  const laidEdges: FlowLayoutEdge[] = (layout.edges || []).map((e) => ({
    id: e.id,
    sources: e.sources,
    targets: e.targets,
    label: edgeLabelsById.get(e.id),
    sections: e.sections,
  }));

  return {
    width: Math.max(layout.width || 320, ...groups.map((g) => g.x + g.width + 24)),
    height: Math.max(layout.height || 180, ...groups.map((g) => g.y + g.height + 24)),
    children: positioned,
    edges: laidEdges,
    groups,
  };
}

function hasBadgeOrDetail(badge: string | null, detail: string) {
  return Boolean(badge || detail);
}
