import React, { useMemo } from 'react';
import type { AsciiTreeNode } from '../../utils/asciiTree';
import type { ThemeMode } from '../../types';

interface PositionedNode {
  node: AsciiTreeNode;
  x: number;
  y: number;
  depth: number;
  isRoot: boolean;
  isLeaf: boolean;
}

interface PositionedEdge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label?: 'L' | 'R';
}

const H_GAP = 64;
const V_GAP = 72;
const NODE_R = 20;

function layoutTree(root: AsciiTreeNode) {
  const nodes: PositionedNode[] = [];
  const edges: PositionedEdge[] = [];
  let cursor = 0;

  const isBinary = (n: AsciiTreeNode) => !n.children?.length;

  function place(node: AsciiTreeNode, depth: number, isRoot: boolean): number {
    let x = 0;
    let placedChildren: Array<{ x: number; y: number; side?: 'L' | 'R' }> = [];

    if (node.children && node.children.length > 0) {
      for (const child of node.children) {
        const cx = place(child, depth + 1, false);
        placedChildren.push({ x: cx, y: (depth + 1) * V_GAP });
      }
      x = (placedChildren[0].x + placedChildren[placedChildren.length - 1].x) / 2;
    } else if (node.left && node.right) {
      const lx = place(node.left, depth + 1, false);
      const rx = place(node.right, depth + 1, false);
      x = (lx + rx) / 2;
      placedChildren = [
        { x: lx, y: (depth + 1) * V_GAP, side: 'L' },
        { x: rx, y: (depth + 1) * V_GAP, side: 'R' },
      ];
    } else if (node.left) {
      const lx = place(node.left, depth + 1, false);
      x = lx + H_GAP * 0.52;
      cursor = Math.max(cursor, x + H_GAP);
      placedChildren = [{ x: lx, y: (depth + 1) * V_GAP, side: 'L' }];
    } else if (node.right) {
      x = cursor;
      cursor += H_GAP * 0.52;
      const rx = place(node.right, depth + 1, false);
      placedChildren = [{ x: rx, y: (depth + 1) * V_GAP, side: 'R' }];
    } else {
      x = cursor;
      cursor += H_GAP;
    }

    const y = depth * V_GAP;
    const isLeaf = isBinary(node) ? !node.left && !node.right : !node.children?.length;
    nodes.push({ node, x, y, depth, isRoot, isLeaf });
    const showSideLabel = placedChildren.length === 1 && Boolean(placedChildren[0].side);

    for (const child of placedChildren) {
      edges.push({
        x1: x,
        y1: y,
        x2: child.x,
        y2: child.y,
        label: showSideLabel ? child.side : undefined,
      });
    }
    return x;
  }

  place(root, 0, true);

  let minX = Infinity;
  let maxX = -Infinity;
  let maxY = 0;
  for (const n of nodes) {
    const halfW = Math.max(NODE_R, n.node.label.length * 5.2 + 12);
    minX = Math.min(minX, n.x - halfW);
    maxX = Math.max(maxX, n.x + halfW);
    maxY = Math.max(maxY, n.y + NODE_R);
  }

  const padX = 28;
  const padY = 26;
  const offsetX = -minX + padX;
  const offsetY = NODE_R + padY;
  const width = Math.max(220, Math.ceil(maxX - minX + padX * 2));
  const height = Math.max(120, Math.ceil(maxY + offsetY + padY));

  return { nodes, edges, offsetX, offsetY, width, height };
}

interface AsciiTreeDiagramProps {
  root: AsciiTreeNode;
  theme: ThemeMode;
  label?: string;
}

export const AsciiTreeDiagram: React.FC<AsciiTreeDiagramProps> = ({ root, theme, label }) => {
  const layout = useMemo(() => layoutTree(root), [root]);
  const dark = theme === 'dark';

  const edgeColor = dark ? 'rgba(129, 140, 248, 0.55)' : 'rgba(79, 70, 229, 0.48)';
  const edgeLabelBg = dark ? '#111118' : '#FAF9F6';
  const edgeLabelInk = dark ? '#A5B4FC' : '#4338CA';
  const bg = dark ? 'rgba(9, 9, 14, 0.65)' : '#FAF9F6';

  return (
    <div
      className="ng-diagram-card ng-diagram-scroll my-2.5 rounded-xl border border-indigo-500/20 overflow-x-auto p-3"
      style={{ backgroundColor: bg }}
    >
      <svg
        role="img"
        aria-label={label || `Tree diagram rooted at ${root.label}`}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        width={layout.width}
        height={layout.height}
        className="ng-diagram-svg mx-auto block max-w-full h-auto select-none"
      >
        <g transform={`translate(${layout.offsetX}, ${layout.offsetY})`}>
          {layout.edges.map((e, idx) => {
            const mx = (e.x1 + e.x2) / 2;
            const my = (e.y1 + e.y2) / 2;
            return (
              <g key={idx}>
                <line
                  x1={e.x1}
                  y1={e.y1}
                  x2={e.x2}
                  y2={e.y2}
                  stroke={edgeColor}
                  strokeWidth={2}
                  strokeLinecap="round"
                />
                {e.label && (
                  <g transform={`translate(${mx}, ${my})`}>
                    <rect
                      x={-9}
                      y={-8}
                      width={18}
                      height={16}
                      rx={5}
                      fill={edgeLabelBg}
                      stroke={edgeColor}
                      strokeWidth={1}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={9}
                      fontWeight={700}
                      fontFamily="'JetBrains Mono', monospace"
                      fill={edgeLabelInk}
                    >
                      {e.label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {layout.nodes.map((n, idx) => {
            const textLen = n.node.label.length;
            const pillW = Math.max(NODE_R * 2, textLen * 9.5 + 22);
            const isCircle = textLen <= 2;

            const fill = n.isRoot
              ? dark ? '#312E81' : '#E0E7FF'
              : n.isLeaf
                ? dark ? '#064E3B' : '#D1FAE5'
                : dark ? '#181822' : '#FFFFFF';
            const stroke = n.isRoot
              ? dark ? '#818CF8' : '#4F46E5'
              : n.isLeaf
                ? dark ? '#34D399' : '#059669'
                : dark ? '#6366F1' : '#4F46E5';
            const ink = n.isRoot
              ? dark ? '#E0E7FF' : '#312E81'
              : n.isLeaf
                ? dark ? '#D1FAE5' : '#065F46'
                : dark ? '#F4F4F5' : '#18181B';

            return (
              <g key={idx} transform={`translate(${n.x}, ${n.y})`}>
                {isCircle ? (
                  <circle r={NODE_R} fill={fill} stroke={stroke} strokeWidth={2} />
                ) : (
                  <rect
                    x={-pillW / 2}
                    y={-NODE_R + 2}
                    width={pillW}
                    height={NODE_R * 2 - 4}
                    rx={NODE_R - 2}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={2}
                  />
                )}
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={textLen > 6 ? 11 : 13}
                  fontWeight={700}
                  fontFamily="'JetBrains Mono', monospace"
                  fill={ink}
                >
                  {n.node.label}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
};
