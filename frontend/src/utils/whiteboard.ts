import type { FlowRole, ThemeMode } from '../types';
import { ROLE_ICON_PATHS, ROLE_PALETTE } from './flowTheme.ts';
import { stripInlineMarkup } from './noteQuality.ts';

export type BoardScope = 'chapter' | 'full';
export type BoardViewMode = 'notes' | 'split' | 'full';
export type BgPattern = 'dots' | 'lines' | 'blank';

export interface Point {
  x: number;
  y: number;
}

interface BaseElement {
  id: string;
  color: string;
  width: number;
}

export interface PenElement extends BaseElement {
  kind: 'pen';
  points: Point[];
}

export interface ShapeElement extends BaseElement {
  kind: 'line' | 'arrow' | 'rect' | 'circle' | 'diamond';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  filled: boolean;
  label?: string;
}

export interface TextElement extends BaseElement {
  kind: 'text';
  x: number;
  y: number;
  text: string;
  fontSize: number;
  handwritten: boolean;
}

export interface StencilElement extends BaseElement {
  kind: 'stencil';
  x: number;
  y: number;
  w: number;
  h: number;
  role: FlowRole;
  label: string;
  detail?: string;
  badge?: string;
}

export interface StickyElement extends BaseElement {
  kind: 'sticky';
  x: number;
  y: number;
  w: number;
  h: number;
  title?: string;
  text: string;
}

export interface ZoneElement extends BaseElement {
  kind: 'zone';
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

export type BoardElement =
  | PenElement
  | ShapeElement
  | TextElement
  | StencilElement
  | StickyElement
  | ZoneElement;

export interface StoredBoard {
  elements: BoardElement[];
  bg: BgPattern;
  boardTheme: ThemeMode;
  updatedAt?: string;
}

export interface StencilDef {
  role: FlowRole;
  label: string;
  shortTitle: string;
  badge?: string;
  colorDark: string;
  colorLight: string;
}

export const ENGINEERING_STENCILS: StencilDef[] = [
  { role: 'client', label: 'Client / User', shortTitle: 'Client', badge: 'User', colorDark: '#38BDF8', colorLight: '#0284C7' },
  { role: 'load_balancer', label: 'CDN / LB / Gateway', shortTitle: 'Load Balancer', badge: 'L7', colorDark: '#2DD4BF', colorLight: '#0D9488' },
  { role: 'server', label: 'App Server / Worker', shortTitle: 'App Server', badge: 'API', colorDark: '#818CF8', colorLight: '#4F46E5' },
  { role: 'cache', label: 'Cache (RAM / Redis)', shortTitle: 'Redis Cache', badge: 'RAM', colorDark: '#FBBF24', colorLight: '#D97706' },
  { role: 'database', label: 'Database', shortTitle: 'PostgreSQL', badge: 'SQL', colorDark: '#34D399', colorLight: '#059669' },
  { role: 'object_storage', label: 'Object Storage / S3', shortTitle: 'S3 Bucket', badge: 'Blob', colorDark: '#A78BFA', colorLight: '#7C3AED' },
  { role: 'queue', label: 'Queue / Stream', shortTitle: 'Event Queue', badge: 'Async', colorDark: '#FB923C', colorLight: '#EA580C' },
  { role: 'warning', label: 'Warning / Bottleneck', shortTitle: 'Bottleneck', badge: 'Risk', colorDark: '#FB7185', colorLight: '#E11D48' },
  { role: 'note', label: 'Sticky Note', shortTitle: 'Note', colorDark: '#FDE047', colorLight: '#CA8A04' },
];

export const SPLIT_WIDTH_KEY = 'notesgen_whiteboard_split_pct';

export function boardStorageKey(lectureId: string, scope: BoardScope, chapterId?: string): string {
  if (scope === 'chapter' && chapterId) {
    return `notesgen_whiteboard:${lectureId}:ch:${chapterId}`;
  }
  return `notesgen_whiteboard:${lectureId}:full`;
}

export function legacyBoardStorageKey(lectureId: string): string {
  return `notesgen_whiteboard:${lectureId}`;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Load a chapter-scoped or full-lecture board. If a single legacy key exists for this lecture
 * (`notesgen_whiteboard:<lectureId>`) and `:full` has not yet been created, migrate it safely into
 * `:full` while keeping the original key untouched as a backup.
 */
export function loadAndMigrateBoard(
  storage: StorageLike,
  lectureId: string,
  scope: BoardScope,
  chapterId: string | undefined,
  defaultTheme: ThemeMode
): { board: StoredBoard; migratedFromLegacy: boolean } {
  const key = boardStorageKey(lectureId, scope, chapterId);
  const fullKey = boardStorageKey(lectureId, 'full');
  let migratedFromLegacy = false;

  try {
    const existingFull = storage.getItem(fullKey);
    if (!existingFull) {
      const legacyRaw = storage.getItem(legacyBoardStorageKey(lectureId));
      if (legacyRaw) {
        storage.setItem(fullKey, legacyRaw);
        migratedFromLegacy = true;
      }
    }

    const raw = storage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredBoard>;
      return {
        board: {
          elements: Array.isArray(parsed.elements) ? parsed.elements : [],
          bg: parsed.bg === 'lines' || parsed.bg === 'blank' ? parsed.bg : 'dots',
          boardTheme: parsed.boardTheme === 'light' || parsed.boardTheme === 'dark' ? parsed.boardTheme : defaultTheme,
          updatedAt: parsed.updatedAt,
        },
        migratedFromLegacy: migratedFromLegacy && key === fullKey,
      };
    }
  } catch {
    // Corrupted JSON or storage blocked — fall through to fresh board without throwing
  }

  return {
    board: { elements: [], bg: 'dots', boardTheme: defaultTheme },
    migratedFromLegacy: false,
  };
}

export function uid(prefix = 'wb'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function getElementBounds(el: BoardElement): { minX: number; minY: number; maxX: number; maxY: number } {
  if (el.kind === 'pen') {
    if (!el.points.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of el.points) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    return { minX: minX - el.width, minY: minY - el.width, maxX: maxX + el.width, maxY: maxY + el.width };
  }
  if (el.kind === 'stencil' || el.kind === 'sticky' || el.kind === 'zone') {
    return { minX: el.x, minY: el.y, maxX: el.x + el.w, maxY: el.y + el.h };
  }
  if (el.kind === 'text') {
    const lines = el.text.split('\n');
    const maxChars = Math.max(...lines.map((l) => l.length), 1);
    return {
      minX: el.x,
      minY: el.y,
      maxX: el.x + maxChars * el.fontSize * 0.56 + 10,
      maxY: el.y + lines.length * el.fontSize * 1.3 + 8,
    };
  }
  return {
    minX: Math.min(el.x1, el.x2) - el.width,
    minY: Math.min(el.y1, el.y2) - el.width,
    maxX: Math.max(el.x1, el.x2) + el.width,
    maxY: Math.max(el.y1, el.y2) + el.width,
  };
}

export function getSceneBounds(elements: BoardElement[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (!elements.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    const b = getElementBounds(el);
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
  }
  return { minX, minY, maxX, maxY };
}

export function moveElement(el: BoardElement, dx: number, dy: number): BoardElement {
  switch (el.kind) {
    case 'pen':
      return { ...el, points: el.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
    case 'line':
    case 'arrow':
    case 'rect':
    case 'circle':
    case 'diamond':
      return { ...el, x1: el.x1 + dx, y1: el.y1 + dy, x2: el.x2 + dx, y2: el.y2 + dy };
    case 'text':
    case 'stencil':
    case 'sticky':
    case 'zone':
      return { ...el, x: el.x + dx, y: el.y + dy };
  }
}

export function createStencilElement(
  role: FlowRole,
  centerX: number,
  centerY: number,
  theme: ThemeMode
): StencilElement | StickyElement {
  const def = ENGINEERING_STENCILS.find((s) => s.role === role);
  const style = ROLE_PALETTE[theme][role];
  if (role === 'note') {
    return {
      id: uid('sticky'),
      kind: 'sticky',
      x: Math.round(centerX - 105),
      y: Math.round(centerY - 58),
      w: 210,
      h: 116,
      color: style.stroke,
      width: 2,
      title: 'Note',
      text: 'Double-click to edit…',
    };
  }
  return {
    id: uid('st'),
    kind: 'stencil',
    x: Math.round(centerX - 88),
    y: Math.round(centerY - 36),
    w: 176,
    h: 72,
    role,
    color: style.stroke,
    width: 2,
    label: def?.shortTitle || role.replace(/_/g, ' '),
    badge: def?.badge,
  };
}

export function createPinnedStickyElement(
  title: string,
  rawText: string,
  existingElements: BoardElement[],
  theme: ThemeMode
): StickyElement {
  const cleanTitle = stripInlineMarkup(title || 'Study Note').trim().slice(0, 48);
  const cleanBody = stripInlineMarkup(rawText || '').trim().slice(0, 280);
  const bounds = getSceneBounds(existingElements);
  const x = bounds ? Math.round(bounds.maxX + 48) : 48;
  const y = bounds ? Math.round(Math.max(40, bounds.minY)) : 48;
  const lines = Math.max(3, Math.ceil(cleanBody.length / 32));
  const h = Math.min(240, Math.max(112, 46 + lines * 20));
  return {
    id: uid('pin'),
    kind: 'sticky',
    x,
    y,
    w: 248,
    h,
    color: ROLE_PALETTE[theme].note.stroke,
    width: 2,
    title: cleanTitle,
    text: cleanBody,
  };
}

interface FlowGraphInput {
  children: Array<{
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    title: string[];
    detail: string[];
    role: FlowRole;
    badge?: string | null;
  }>;
  edges: Array<{
    id: string;
    label?: string;
    sections?: Array<{ startPoint: Point; endPoint: Point; bendPoints?: Point[] }>;
  }>;
  groups: Array<{ label: string; x: number; y: number; width: number; height: number }>;
}

/**
 * Clone a generated FlowLayoutGraph onto the active board as editable zones, stencils, and arrows.
 * Places the imported diagram in open space to the right of existing drawings instead of overwriting them.
 */
export function importFlowDiagramToElements(
  graph: FlowGraphInput,
  existingElements: BoardElement[],
  theme: ThemeMode
): BoardElement[] {
  const existingBounds = getSceneBounds(existingElements);
  const offsetX = existingBounds ? Math.round(existingBounds.maxX + 72) : 40;
  const offsetY = existingBounds ? Math.round(Math.max(40, existingBounds.minY)) : 40;
  const palette = ROLE_PALETTE[theme];
  const created: BoardElement[] = [];

  for (const g of graph.groups) {
    created.push({
      id: uid('zone'),
      kind: 'zone',
      x: Math.round(g.x + offsetX),
      y: Math.round(g.y + offsetY),
      w: Math.round(g.width),
      h: Math.round(g.height),
      label: g.label,
      color: theme === 'dark' ? '#71717A' : '#52525B',
      width: 1.5,
    });
  }

  for (const e of graph.edges) {
    for (const s of e.sections || []) {
      created.push({
        id: uid('arr'),
        kind: 'arrow',
        x1: Math.round(s.startPoint.x + offsetX),
        y1: Math.round(s.startPoint.y + offsetY),
        x2: Math.round(s.endPoint.x + offsetX),
        y2: Math.round(s.endPoint.y + offsetY),
        color: theme === 'dark' ? '#A1A1AA' : '#52525B',
        width: 2,
        filled: false,
        label: e.label || undefined,
      });
    }
  }

  for (const n of graph.children) {
    const style = palette[n.role];
    created.push({
      id: uid('st'),
      kind: 'stencil',
      x: Math.round(n.x + offsetX),
      y: Math.round(n.y + offsetY),
      w: Math.round(n.width),
      h: Math.round(n.height),
      role: n.role,
      color: style.stroke,
      width: 2,
      label: n.title.join(' '),
      detail: n.detail.length ? n.detail.join(' ') : undefined,
      badge: n.badge || undefined,
    });
  }

  return created;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveInk(color: string, boardTheme: ThemeMode): string {
  if (boardTheme === 'light' && color.toUpperCase() === '#F4F4F5') return '#18181B';
  if (boardTheme === 'dark' && color.toUpperCase() === '#18181B') return '#F4F4F5';
  return color;
}

export function exportBoardToSvg(
  elements: BoardElement[],
  bg: BgPattern,
  boardTheme: ThemeMode
): string {
  const bounds = getSceneBounds(elements) || { minX: 0, minY: 0, maxX: 640, maxY: 360 };
  const pad = 40;
  const x0 = bounds.minX - pad;
  const y0 = bounds.minY - pad;
  const w = Math.max(320, Math.ceil(bounds.maxX - bounds.minX + pad * 2));
  const h = Math.max(200, Math.ceil(bounds.maxY - bounds.minY + pad * 2));
  const bgColor = boardTheme === 'dark' ? '#0A0A0C' : '#FAF9F6';
  const dotColor = boardTheme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(24,24,27,0.1)';
  const palette = ROLE_PALETTE[boardTheme];
  const primaryText = boardTheme === 'dark' ? '#F4F4F5' : '#18181B';

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x0} ${y0} ${w} ${h}">`,
    `<defs><pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="12" cy="12" r="1.1" fill="${dotColor}"/></pattern></defs>`,
    `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="${bgColor}"/>`,
  ];
  if (bg === 'dots') parts.push(`<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="url(#grid)"/>`);

  for (const el of elements) {
    const color = resolveInk(el.color, boardTheme);
    if (el.kind === 'zone') {
      parts.push(`<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="14" fill="none" stroke="${color}" stroke-dasharray="6 5" stroke-width="1.4" opacity="0.65"/>`);
      parts.push(`<text x="${el.x + 14}" y="${el.y + 16}" font-family="'JetBrains Mono', monospace" font-size="11" font-weight="600" fill="${color}">${escapeXml(el.label.toUpperCase())}</text>`);
    } else if (el.kind === 'pen' && el.points.length > 0) {
      const d = el.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      parts.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${el.width}" stroke-linecap="round" stroke-linejoin="round"/>`);
    } else if (el.kind === 'line' || el.kind === 'arrow') {
      parts.push(`<line x1="${el.x1}" y1="${el.y1}" x2="${el.x2}" y2="${el.y2}" stroke="${color}" stroke-width="${el.width}" stroke-linecap="round"/>`);
      if (el.kind === 'arrow') {
        const ang = Math.atan2(el.y2 - el.y1, el.x2 - el.x1);
        const len = Math.max(10, el.width * 3.6);
        const ax = el.x2 - len * Math.cos(ang - Math.PI / 6);
        const ay = el.y2 - len * Math.sin(ang - Math.PI / 6);
        const bx = el.x2 - len * Math.cos(ang + Math.PI / 6);
        const by = el.y2 - len * Math.sin(ang + Math.PI / 6);
        parts.push(`<polyline points="${ax.toFixed(1)},${ay.toFixed(1)} ${el.x2},${el.y2} ${bx.toFixed(1)},${by.toFixed(1)}" fill="none" stroke="${color}" stroke-width="${el.width}" stroke-linecap="round" stroke-linejoin="round"/>`);
      }
      if (el.label) {
        const mx = (el.x1 + el.x2) / 2;
        const my = (el.y1 + el.y2) / 2;
        parts.push(`<text x="${mx}" y="${my - 6}" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="11" fill="${primaryText}">${escapeXml(el.label)}</text>`);
      }
    } else if (el.kind === 'rect') {
      const rx = Math.min(el.x1, el.x2);
      const ry = Math.min(el.y1, el.y2);
      parts.push(`<rect x="${rx}" y="${ry}" width="${Math.abs(el.x2 - el.x1)}" height="${Math.abs(el.y2 - el.y1)}" rx="10" fill="${el.filled ? color : 'none'}" fill-opacity="${el.filled ? 0.14 : 0}" stroke="${color}" stroke-width="${el.width}"/>`);
    } else if (el.kind === 'circle') {
      parts.push(`<ellipse cx="${(el.x1 + el.x2) / 2}" cy="${(el.y1 + el.y2) / 2}" rx="${Math.abs(el.x2 - el.x1) / 2}" ry="${Math.abs(el.y2 - el.y1) / 2}" fill="${el.filled ? color : 'none'}" fill-opacity="${el.filled ? 0.14 : 0}" stroke="${color}" stroke-width="${el.width}"/>`);
    } else if (el.kind === 'diamond') {
      const mx = (el.x1 + el.x2) / 2;
      const my = (el.y1 + el.y2) / 2;
      parts.push(`<polygon points="${mx},${el.y1} ${el.x2},${my} ${mx},${el.y2} ${el.x1},${my}" fill="${el.filled ? color : 'none'}" fill-opacity="${el.filled ? 0.14 : 0}" stroke="${color}" stroke-width="${el.width}"/>`);
    } else if (el.kind === 'text') {
      el.text.split('\n').forEach((line, i) => {
        parts.push(`<text x="${el.x}" y="${el.y + (i + 1) * el.fontSize * 1.15}" font-family="${el.handwritten ? "'Patrick Hand', cursive" : "'Inter', sans-serif"}" font-size="${el.fontSize}" fill="${color}">${escapeXml(line)}</text>`);
      });
    } else if (el.kind === 'stencil') {
      const st = palette[el.role];
      parts.push(`<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="12" fill="${st.fill}" stroke="${st.stroke}" stroke-width="2"/>`);
      const iconPaths = ROLE_ICON_PATHS[el.role] || [];
      parts.push(`<g transform="translate(${el.x + 12} ${el.y + 14}) scale(0.7)" fill="none" stroke="${st.iconColor}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${iconPaths.map((p) => `<path d="${p}"/>`).join('')}</g>`);
      if (el.badge) {
        parts.push(`<text x="${el.x + el.w - 12}" y="${el.y + 20}" text-anchor="end" font-family="'JetBrains Mono', monospace" font-size="10" font-weight="600" fill="${st.badgeText}">${escapeXml(el.badge)}</text>`);
      }
      parts.push(`<text x="${el.x + 36}" y="${el.y + el.h / 2 + 5}" font-family="'Patrick Hand', cursive" font-size="16" font-weight="600" fill="${primaryText}">${escapeXml(el.label)}</text>`);
    } else if (el.kind === 'sticky') {
      const st = palette.note;
      parts.push(`<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="8" fill="${st.fill}" stroke="${st.stroke}" stroke-width="1.8"/>`);
      if (el.title) {
        parts.push(`<text x="${el.x + 12}" y="${el.y + 22}" font-family="'JetBrains Mono', monospace" font-size="11" font-weight="700" fill="${st.badgeText}">${escapeXml(el.title)}</text>`);
      }
      el.text.split('\n').slice(0, 6).forEach((line, i) => {
        parts.push(`<text x="${el.x + 12}" y="${el.y + 42 + i * 18}" font-family="'Patrick Hand', cursive" font-size="15" fill="${primaryText}">${escapeXml(line.slice(0, 42))}</text>`);
      });
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
}

export function drawBoardElement(ctx: CanvasRenderingContext2D, el: BoardElement, boardTheme: ThemeMode) {
  const color = resolveInk(el.color, boardTheme);
  const palette = ROLE_PALETTE[boardTheme];
  const primaryText = boardTheme === 'dark' ? '#F4F4F5' : '#18181B';
  const mutedText = boardTheme === 'dark' ? '#A1A1AA' : '#52525B';

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = el.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (el.kind === 'zone') {
    ctx.setLineDash([7, 5]);
    ctx.strokeStyle = boardTheme === 'dark' ? 'rgba(161,161,170,0.45)' : 'rgba(82,82,91,0.4)';
    ctx.fillStyle = boardTheme === 'dark' ? 'rgba(255,255,255,0.02)' : 'rgba(24,24,27,0.02)';
    ctx.beginPath();
    ctx.roundRect(el.x, el.y, el.w, el.h, 14);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = "600 10px 'JetBrains Mono', monospace";
    ctx.fillStyle = mutedText;
    ctx.textBaseline = 'top';
    ctx.fillText(el.label.toUpperCase(), el.x + 14, el.y + 8);
  } else if (el.kind === 'pen') {
    const pts = el.points;
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, el.width * 0.55, 0, Math.PI * 2);
      ctx.fill();
    } else if (pts.length > 1) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2);
      }
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
      ctx.stroke();
    }
  } else if (el.kind === 'line' || el.kind === 'arrow') {
    ctx.beginPath();
    ctx.moveTo(el.x1, el.y1);
    ctx.lineTo(el.x2, el.y2);
    ctx.stroke();
    if (el.kind === 'arrow') {
      const ang = Math.atan2(el.y2 - el.y1, el.x2 - el.x1);
      const len = Math.max(11, el.width * 3.8);
      ctx.beginPath();
      ctx.moveTo(el.x2, el.y2);
      ctx.lineTo(el.x2 - len * Math.cos(ang - Math.PI / 6), el.y2 - len * Math.sin(ang - Math.PI / 6));
      ctx.moveTo(el.x2, el.y2);
      ctx.lineTo(el.x2 - len * Math.cos(ang + Math.PI / 6), el.y2 - len * Math.sin(ang + Math.PI / 6));
      ctx.stroke();
    }
    if (el.label) {
      const mx = (el.x1 + el.x2) / 2;
      const my = (el.y1 + el.y2) / 2;
      ctx.font = "600 11px 'JetBrains Mono', monospace";
      const tw = ctx.measureText(el.label).width + 12;
      ctx.fillStyle = boardTheme === 'dark' ? '#18181E' : '#FFFFFF';
      ctx.strokeStyle = boardTheme === 'dark' ? '#272732' : '#E5E2D9';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(mx - tw / 2, my - 10, tw, 20, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = primaryText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(el.label, mx, my);
    }
  } else if (el.kind === 'rect') {
    const x = Math.min(el.x1, el.x2);
    const y = Math.min(el.y1, el.y2);
    const w = Math.abs(el.x2 - el.x1);
    const h = Math.abs(el.y2 - el.y1);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, Math.min(10, w / 4, h / 4));
    if (el.filled) {
      ctx.save();
      ctx.globalAlpha = boardTheme === 'dark' ? 0.16 : 0.12;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
  } else if (el.kind === 'circle') {
    ctx.beginPath();
    ctx.ellipse((el.x1 + el.x2) / 2, (el.y1 + el.y2) / 2, Math.max(1, Math.abs(el.x2 - el.x1) / 2), Math.max(1, Math.abs(el.y2 - el.y1) / 2), 0, 0, Math.PI * 2);
    if (el.filled) {
      ctx.save();
      ctx.globalAlpha = boardTheme === 'dark' ? 0.16 : 0.12;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
  } else if (el.kind === 'diamond') {
    const mx = (el.x1 + el.x2) / 2;
    const my = (el.y1 + el.y2) / 2;
    ctx.beginPath();
    ctx.moveTo(mx, el.y1);
    ctx.lineTo(el.x2, my);
    ctx.lineTo(mx, el.y2);
    ctx.lineTo(el.x1, my);
    ctx.closePath();
    if (el.filled) {
      ctx.save();
      ctx.globalAlpha = boardTheme === 'dark' ? 0.16 : 0.12;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
  } else if (el.kind === 'text') {
    ctx.font = `${el.handwritten ? '' : '500 '}${el.fontSize}px ${el.handwritten ? "'Patrick Hand', cursive, sans-serif" : "'Inter', sans-serif"}`;
    ctx.textBaseline = 'top';
    el.text.split('\n').forEach((line, i) => ctx.fillText(line, el.x, el.y + i * el.fontSize * 1.3));
  } else if (el.kind === 'stencil') {
    const st = palette[el.role];
    ctx.fillStyle = st.fill;
    ctx.strokeStyle = st.stroke;
    ctx.lineWidth = 2;
    if (el.role === 'database') {
      const capH = 12;
      ctx.beginPath();
      ctx.moveTo(el.x, el.y + capH / 2);
      ctx.lineTo(el.x, el.y + el.h - capH / 2);
      ctx.ellipse(el.x + el.w / 2, el.y + el.h - capH / 2, el.w / 2, capH / 2, 0, Math.PI, 0, true);
      ctx.lineTo(el.x + el.w, el.y + capH / 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(el.x + el.w / 2, el.y + capH / 2, el.w / 2, capH / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.roundRect(el.x, el.y, el.w, el.h, 12);
      ctx.fill();
      ctx.stroke();
    }

    // Icon badge using Path2D from shared ROLE_ICON_PATHS
    const topOff = el.role === 'database' ? 12 : 6;
    ctx.fillStyle = st.iconBg;
    ctx.beginPath();
    ctx.roundRect(el.x + 10, el.y + topOff + 6, 22, 22, 6);
    ctx.fill();
    if (typeof Path2D !== 'undefined') {
      ctx.save();
      ctx.translate(el.x + 14, el.y + topOff + 10);
      ctx.scale(0.58, 0.58);
      ctx.strokeStyle = st.iconColor;
      ctx.lineWidth = 2.2;
      for (const d of ROLE_ICON_PATHS[el.role] || []) {
        ctx.stroke(new Path2D(d));
      }
      ctx.restore();
    }

    if (el.badge) {
      ctx.font = "600 9.5px 'JetBrains Mono', monospace";
      const bw = Math.max(32, ctx.measureText(el.badge).width + 12);
      const bx = el.x + el.w - bw - 8;
      const by = el.y + topOff + 8;
      ctx.fillStyle = st.badgeBg;
      ctx.strokeStyle = st.badgeBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, 17, 8.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = st.badgeText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(el.badge, bx + bw / 2, by + 8.5);
      ctx.textAlign = 'left';
    }

    ctx.font = "600 16px 'Patrick Hand', cursive, sans-serif";
    ctx.fillStyle = primaryText;
    ctx.textBaseline = 'middle';
    const textY = el.detail ? el.y + el.h * 0.58 : el.y + el.h * 0.62;
    ctx.fillText(el.label, el.x + 38, textY, el.w - 48);
    if (el.detail) {
      ctx.font = "500 10px 'JetBrains Mono', monospace";
      ctx.fillStyle = mutedText;
      ctx.fillText(el.detail, el.x + 12, el.y + el.h - 11, el.w - 24);
    }
  } else if (el.kind === 'sticky') {
    const st = palette.note;
    ctx.fillStyle = st.fill;
    ctx.strokeStyle = st.stroke;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(el.x, el.y, el.w, el.h, 8);
    ctx.fill();
    ctx.stroke();
    let ty = el.y + 12;
    if (el.title) {
      ctx.font = "700 10px 'JetBrains Mono', monospace";
      ctx.fillStyle = st.badgeText;
      ctx.textBaseline = 'top';
      ctx.fillText(el.title.toUpperCase(), el.x + 12, ty, el.w - 24);
      ty += 18;
    }
    ctx.font = "15px 'Patrick Hand', cursive, sans-serif";
    ctx.fillStyle = primaryText;
    ctx.textBaseline = 'top';
    const maxW = el.w - 24;
    const words = el.text.replace(/\n+/g, ' \n ').split(' ');
    let line = '';
    for (const word of words) {
      if (ty > el.y + el.h - 20) break;
      if (word === '\n') {
        if (line.trim()) ctx.fillText(line.trim(), el.x + 12, ty, maxW);
        ty += 18;
        line = '';
        continue;
      }
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > maxW && line) {
        ctx.fillText(line, el.x + 12, ty, maxW);
        ty += 18;
        line = word;
      } else {
        line = next;
      }
    }
    if (line.trim() && ty <= el.y + el.h - 18) ctx.fillText(line.trim(), el.x + 12, ty, maxW);
  }

  ctx.restore();
}

export function renderBoardSnapshotDataUrl(
  elements: BoardElement[],
  bg: BgPattern,
  boardTheme: ThemeMode,
  maxDim = 1280
): string | null {
  if (!elements.length || typeof document === 'undefined') return null;
  const bounds = getSceneBounds(elements);
  if (!bounds) return null;
  const pad = 32;
  const rawW = Math.max(320, bounds.maxX - bounds.minX + pad * 2);
  const rawH = Math.max(200, bounds.maxY - bounds.minY + pad * 2);
  const scale = Math.min(2, maxDim / Math.max(rawW, rawH));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(rawW * scale);
  canvas.height = Math.ceil(rawH * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(scale, scale);
  ctx.fillStyle = boardTheme === 'dark' ? '#0A0A0C' : '#FAF9F6';
  ctx.fillRect(0, 0, rawW, rawH);
  if (bg === 'dots') {
    ctx.fillStyle = boardTheme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(24,24,27,0.09)';
    for (let x = 12; x < rawW; x += 24) {
      for (let y = 12; y < rawH; y += 24) {
        ctx.beginPath();
        ctx.arc(x, y, 1.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.translate(-bounds.minX + pad, -bounds.minY + pad);
  for (const el of elements) {
    drawBoardElement(ctx, el, boardTheme);
  }
  return canvas.toDataURL('image/png');
}
