import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Circle,
  Diamond,
  Download,
  Eraser,
  Grid,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  PenTool,
  Redo2,
  Rows3,
  Square,
  Sun,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import type { ThemeMode } from '../../types';

type Tool = 'pen' | 'line' | 'arrow' | 'rect' | 'circle' | 'diamond' | 'text' | 'eraser';
type BgPattern = 'dots' | 'lines' | 'blank';

interface Point {
  x: number;
  y: number;
}

interface BaseElement {
  id: string;
  color: string;
  width: number;
}

interface PenElement extends BaseElement {
  kind: 'pen';
  points: Point[];
}

interface ShapeElement extends BaseElement {
  kind: 'line' | 'arrow' | 'rect' | 'circle' | 'diamond';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  filled: boolean;
}

interface TextElement extends BaseElement {
  kind: 'text';
  x: number;
  y: number;
  text: string;
  fontSize: number;
  handwritten: boolean;
}

type BoardElement = PenElement | ShapeElement | TextElement;

interface StoredBoard {
  elements: BoardElement[];
  bg: BgPattern;
  boardTheme: ThemeMode;
}

const DARK_COLORS = ['#F4F4F5', '#818CF8', '#34D399', '#FBBF24', '#FB7185', '#38BDF8', '#C084FC', '#FB923C'];
const LIGHT_COLORS = ['#18181B', '#4F46E5', '#059669', '#D97706', '#E11D48', '#0284C7', '#7C3AED', '#EA580C'];

const TOOLS: { id: Tool; label: string; shortcut: string; icon: React.ReactNode }[] = [
  { id: 'pen', label: 'Pen (Freehand)', shortcut: 'P', icon: <PenTool className="w-4 h-4" /> },
  { id: 'line', label: 'Line', shortcut: 'L', icon: <Minus className="w-4 h-4" /> },
  { id: 'arrow', label: 'Arrow', shortcut: 'A', icon: <ArrowUpRight className="w-4 h-4" /> },
  { id: 'rect', label: 'Rectangle / Square (Shift)', shortcut: 'R', icon: <Square className="w-4 h-4" /> },
  { id: 'circle', label: 'Circle / Ellipse (Shift)', shortcut: 'O', icon: <Circle className="w-4 h-4" /> },
  { id: 'diamond', label: 'Diamond', shortcut: 'D', icon: <Diamond className="w-4 h-4" /> },
  { id: 'text', label: 'Text Note', shortcut: 'T', icon: <Type className="w-4 h-4" /> },
  { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: <Eraser className="w-4 h-4" /> },
];

const WIDTHS = [2, 4, 7];

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function hexWithAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function hitTest(el: BoardElement, pt: Point, radius = 12): boolean {
  if (el.kind === 'pen') {
    if (el.points.length === 1) {
      return Math.hypot(pt.x - el.points[0].x, pt.y - el.points[0].y) <= radius + el.width;
    }
    for (let i = 1; i < el.points.length; i++) {
      if (distToSegment(pt, el.points[i - 1], el.points[i]) <= radius + el.width) return true;
    }
    return false;
  }
  if (el.kind === 'text') {
    const lines = el.text.split('\n');
    const maxChars = Math.max(...lines.map((l) => l.length), 1);
    const w = maxChars * el.fontSize * 0.56 + 10;
    const h = lines.length * el.fontSize * 1.3 + 8;
    return pt.x >= el.x - 6 && pt.x <= el.x + w && pt.y >= el.y - 6 && pt.y <= el.y + h;
  }
  if (el.kind === 'line' || el.kind === 'arrow') {
    return distToSegment(pt, { x: el.x1, y: el.y1 }, { x: el.x2, y: el.y2 }) <= radius + el.width;
  }
  const minX = Math.min(el.x1, el.x2) - radius;
  const maxX = Math.max(el.x1, el.x2) + radius;
  const minY = Math.min(el.y1, el.y2) - radius;
  const maxY = Math.max(el.y1, el.y2) + radius;
  if (pt.x < minX || pt.x > maxX || pt.y < minY || pt.y > maxY) return false;
  if (el.filled) return true;
  // Empty shape: match near perimeter or generously inside small shapes
  const innerW = maxX - minX - 2 * radius;
  const innerH = maxY - minY - 2 * radius;
  if (innerW < 28 || innerH < 28) return true;
  return !(
    pt.x > minX + 2 * radius &&
    pt.x < maxX - 2 * radius &&
    pt.y > minY + 2 * radius &&
    pt.y < maxY - 2 * radius
  );
}

function drawBackground(ctx: CanvasRenderingContext2D, w: number, h: number, bg: BgPattern, boardTheme: ThemeMode) {
  ctx.fillStyle = boardTheme === 'dark' ? '#0C0C12' : '#FAF9F6';
  ctx.fillRect(0, 0, w, h);

  if (bg === 'dots') {
    ctx.fillStyle = boardTheme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(24,24,27,0.12)';
    const step = 24;
    for (let x = step / 2; x < w; x += step) {
      for (let y = step / 2; y < h; y += step) {
        ctx.beginPath();
        ctx.arc(x, y, 1.15, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (bg === 'lines') {
    ctx.strokeStyle = boardTheme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(79,70,229,0.10)';
    ctx.lineWidth = 1;
    const step = 32;
    ctx.beginPath();
    for (let y = step; y < h; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();
  }
}

function drawElement(ctx: CanvasRenderingContext2D, el: BoardElement, boardTheme: ThemeMode) {
  // Flip pure white/black ink dynamically when user toggles board theme so notes stay readable.
  let color = el.color;
  if (boardTheme === 'light' && color.toUpperCase() === '#F4F4F5') color = '#18181B';
  if (boardTheme === 'dark' && color.toUpperCase() === '#18181B') color = '#F4F4F5';

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = el.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (el.kind === 'pen') {
    const pts = el.points;
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, el.width * 0.55, 0, Math.PI * 2);
      ctx.fill();
    } else if (pts.length > 1) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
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
      const angle = Math.atan2(el.y2 - el.y1, el.x2 - el.x1);
      const headLen = Math.max(11, el.width * 3.8);
      ctx.beginPath();
      ctx.moveTo(el.x2, el.y2);
      ctx.lineTo(el.x2 - headLen * Math.cos(angle - Math.PI / 6), el.y2 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.moveTo(el.x2, el.y2);
      ctx.lineTo(el.x2 - headLen * Math.cos(angle + Math.PI / 6), el.y2 - headLen * Math.sin(angle + Math.PI / 6));
      ctx.stroke();
    }
  } else if (el.kind === 'rect') {
    const x = Math.min(el.x1, el.x2);
    const y = Math.min(el.y1, el.y2);
    const w = Math.abs(el.x2 - el.x1);
    const h = Math.abs(el.y2 - el.y1);
    const r = Math.min(10, w / 4, h / 4);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    if (el.filled) {
      ctx.fillStyle = hexWithAlpha(color, boardTheme === 'dark' ? 0.16 : 0.12);
      ctx.fill();
    }
    ctx.stroke();
  } else if (el.kind === 'circle') {
    const cx = (el.x1 + el.x2) / 2;
    const cy = (el.y1 + el.y2) / 2;
    const rx = Math.abs(el.x2 - el.x1) / 2;
    const ry = Math.abs(el.y2 - el.y1) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    if (el.filled) {
      ctx.fillStyle = hexWithAlpha(color, boardTheme === 'dark' ? 0.16 : 0.12);
      ctx.fill();
    }
    ctx.stroke();
  } else if (el.kind === 'diamond') {
    const cx = (el.x1 + el.x2) / 2;
    const cy = (el.y1 + el.y2) / 2;
    ctx.beginPath();
    ctx.moveTo(cx, el.y1);
    ctx.lineTo(el.x2, cy);
    ctx.lineTo(cx, el.y2);
    ctx.lineTo(el.x1, cy);
    ctx.closePath();
    if (el.filled) {
      ctx.fillStyle = hexWithAlpha(color, boardTheme === 'dark' ? 0.16 : 0.12);
      ctx.fill();
    }
    ctx.stroke();
  } else if (el.kind === 'text') {
    ctx.font = `${el.handwritten ? '' : '500 '}${el.fontSize}px ${
      el.handwritten ? "'Patrick Hand', cursive, sans-serif" : "'Inter', sans-serif"
    }`;
    ctx.textBaseline = 'top';
    const lines = el.text.split('\n');
    const lh = el.fontSize * 1.3;
    lines.forEach((line, idx) => {
      ctx.fillText(line, el.x, el.y + idx * lh);
    });
  }

  ctx.restore();
}

function constrainShape(kind: ShapeElement['kind'], x1: number, y1: number, x2: number, y2: number, shift: boolean) {
  if (!shift || (kind !== 'rect' && kind !== 'circle')) return { x2, y2 };
  const dx = x2 - x1;
  const dy = y2 - y1;
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return {
    x2: x1 + (dx >= 0 ? side : -side),
    y2: y1 + (dy >= 0 ? side : -side),
  };
}

interface WhiteboardModalProps {
  isOpen: boolean;
  onClose: () => void;
  storageKey: string;
  title?: string;
  appTheme: ThemeMode;
  docked?: boolean;
}

export const WhiteboardModal: React.FC<WhiteboardModalProps> = ({
  isOpen,
  onClose,
  storageKey,
  title,
  appTheme,
  docked = true,
}) => {
  const fullKey = `notesgen_whiteboard:${storageKey}`;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);

  const [expanded, setExpanded] = useState(!docked);
  const [panelWidth, setPanelWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.max(400, Math.min(560, Math.round(window.innerWidth * 0.44))) : 480
  );
  const [tool, setTool] = useState<Tool>('pen');
  const [boardTheme, setBoardTheme] = useState<ThemeMode>(appTheme);
  const [bg, setBg] = useState<BgPattern>('dots');
  const [color, setColor] = useState<string>(appTheme === 'dark' ? DARK_COLORS[0] : LIGHT_COLORS[0]);
  const [width, setWidth] = useState<number>(4);
  const [filled, setFilled] = useState<boolean>(false);
  const [handwritten, setHandwritten] = useState<boolean>(true);

  const [history, setHistory] = useState<BoardElement[][]>([[]]);
  const [historyIdx, setHistoryIdx] = useState<number>(0);
  const [draft, setDraft] = useState<BoardElement | null>(null);
  const [textPos, setTextPos] = useState<Point | null>(null);
  const [textValue, setTextValue] = useState('');
  const [size, setSize] = useState({ w: 0, h: 0 });
  const isDrawingRef = useRef(false);
  const erasedInDragRef = useRef(false);
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);

  const elements = history[historyIdx] || [];
  const palette = boardTheme === 'dark' ? DARK_COLORS : LIGHT_COLORS;

  // Load saved board for the current lecture when opened
  useEffect(() => {
    if (!isOpen) {
      setHydratedKey(null);
      return;
    }
    try {
      const raw = localStorage.getItem(fullKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredBoard>;
        setHistory([Array.isArray(parsed.elements) ? parsed.elements : []]);
        setHistoryIdx(0);
        setBg(parsed.bg || 'dots');
        const nextTheme = parsed.boardTheme || appTheme;
        setBoardTheme(nextTheme);
        setColor(nextTheme === 'dark' ? DARK_COLORS[0] : LIGHT_COLORS[0]);
      } else {
        setHistory([[]]);
        setHistoryIdx(0);
        setBoardTheme(appTheme);
        setColor(appTheme === 'dark' ? DARK_COLORS[0] : LIGHT_COLORS[0]);
      }
    } catch {
      setHistory([[]]);
      setHistoryIdx(0);
    }
    setHydratedKey(fullKey);
    setDraft(null);
    setTextPos(null);
    setTextValue('');
  }, [isOpen, fullKey, appTheme]);

  // Persist changes only after the loaded state commit for this board key has rendered
  useEffect(() => {
    if (!isOpen || hydratedKey !== fullKey) return;
    try {
      const payload: StoredBoard = { elements, bg, boardTheme };
      localStorage.setItem(fullKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [isOpen, hydratedKey, elements, bg, boardTheme, fullKey]);

  const commitElements = useCallback((next: BoardElement[]) => {
    setHistory((prev) => {
      const base = prev.slice(0, historyIdx + 1);
      base.push(next);
      return base.length > 60 ? base.slice(base.length - 60) : base;
    });
    setHistoryIdx((idx) => Math.min(idx + 1, 59));
  }, [historyIdx]);

  const undo = useCallback(() => {
    setHistoryIdx((idx) => Math.max(0, idx - 1));
  }, []);

  const redo = useCallback(() => {
    setHistoryIdx((idx) => Math.min(history.length - 1, idx + 1));
  }, [history.length]);

  // Observe container dimensions cleanly for DPR rendering
  useEffect(() => {
    if (!isOpen || !containerRef.current) return;
    const node = containerRef.current;
    const update = () => setSize({ w: node.clientWidth, h: node.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(node);
    return () => ro.disconnect();
  }, [isOpen]);

  // Redraw canvas whenever scene, theme, background, or draft updates
  useEffect(() => {
    if (!isOpen || !canvasRef.current || size.w === 0 || size.h === 0) return;
    const canvas = canvasRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBackground(ctx, size.w, size.h, bg, boardTheme);
    for (const el of elements) {
      drawElement(ctx, el, boardTheme);
    }
    if (draft) {
      drawElement(ctx, draft, boardTheme);
    }
  }, [isOpen, size, elements, draft, bg, boardTheme]);

  // Focus text input when opened
  useEffect(() => {
    if (textPos) {
      const t = window.setTimeout(() => textInputRef.current?.focus(), 10);
      return () => window.clearTimeout(t);
    }
  }, [textPos]);

  const commitText = useCallback(() => {
    if (!textPos) return;
    const val = textValue.trim();
    if (val) {
      const el: TextElement = {
        id: uid(),
        kind: 'text',
        x: textPos.x,
        y: textPos.y,
        text: val,
        color,
        width,
        fontSize: handwritten ? 26 : 20,
        handwritten,
      };
      commitElements([...elements, el]);
    }
    setTextPos(null);
    setTextValue('');
  }, [textPos, textValue, color, width, handwritten, elements, commitElements]);

  // Reset fullscreen toggle when reopening
  useEffect(() => {
    if (isOpen) setExpanded(!docked);
  }, [isOpen, docked]);

  // Drag-resize handler for docked desktop right sidebar
  const startResize = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = panelWidth;
    const onMove = (ev: PointerEvent) => {
      const maxW = Math.min(960, Math.round(window.innerWidth * 0.68));
      const next = Math.max(320, Math.min(maxW, startW + (startX - ev.clientX)));
      setPanelWidth(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, [panelWidth]);

  // Keyboard shortcuts while whiteboard is open (skip when user types in inputs/notes/companion)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (textPos) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setTextPos(null);
          setTextValue('');
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditable) return;

      if (e.key === 'Escape' && expanded) {
        e.preventDefault();
        e.stopPropagation();
        if (docked) setExpanded(false);
        else onClose();
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        redo();
        return;
      }
      if (mod || e.altKey) return;
      const shortcutMap: Record<string, Tool> = {
        p: 'pen',
        l: 'line',
        a: 'arrow',
        r: 'rect',
        o: 'circle',
        d: 'diamond',
        t: 'text',
        e: 'eraser',
      };
      const matched = shortcutMap[e.key.toLowerCase()];
      if (matched) setTool(matched);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, textPos, onClose, undo, redo, expanded, docked]);

  const getPointerPos = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const eraseAt = (pt: Point, current: BoardElement[]) => {
    const hitIdx = [...current].reverse().findIndex((el) => hitTest(el, pt));
    if (hitIdx === -1) return null;
    const realIdx = current.length - 1 - hitIdx;
    return current.filter((_, i) => i !== realIdx);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    if (textPos) {
      commitText();
      return;
    }
    const pt = getPointerPos(e);
    if (tool === 'text') {
      setTextPos(pt);
      setTextValue('');
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    erasedInDragRef.current = false;

    if (tool === 'eraser') {
      const next = eraseAt(pt, elements);
      if (next) {
        commitElements(next);
        erasedInDragRef.current = true;
      }
      return;
    }

    if (tool === 'pen') {
      setDraft({ id: uid(), kind: 'pen', color, width, points: [pt] });
    } else {
      setDraft({ id: uid(), kind: tool, color, width, filled, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const pt = getPointerPos(e);

    if (tool === 'eraser') {
      const next = eraseAt(pt, elements);
      if (next) {
        setHistory((prev) => {
          const copy = [...prev];
          if (!erasedInDragRef.current) {
            const sliced = copy.slice(0, historyIdx + 1);
            sliced.push(next);
            return sliced.length > 60 ? sliced.slice(sliced.length - 60) : sliced;
          }
          copy[historyIdx] = next;
          return copy;
        });
        if (!erasedInDragRef.current) {
          setHistoryIdx((idx) => Math.min(idx + 1, 59));
          erasedInDragRef.current = true;
        }
      }
      return;
    }

    setDraft((prev) => {
      if (!prev) return null;
      if (prev.kind === 'pen') {
        return { ...prev, points: [...prev.points, pt] };
      }
      if (prev.kind === 'text') return prev;
      const { x2, y2 } = constrainShape(prev.kind, prev.x1, prev.y1, pt.x, pt.y, e.shiftKey);
      return { ...prev, x2, y2 };
    });
  };

  const finishStroke = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (draft) {
      const isTinyShape =
        draft.kind !== 'pen' &&
        draft.kind !== 'text' &&
        Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) < 3;
      if (!isTinyShape) {
        commitElements([...elements, draft]);
      }
      setDraft(null);
    }
  };

  const handleClear = () => {
    if (!elements.length) return;
    commitElements([]);
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    const safeTitle = (title || 'whiteboard').replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 40);
    a.href = url;
    a.download = `notesgen-${safeTitle}.png`;
    a.click();
  };

  if (!isOpen) return null;

  const isDarkBoard = boardTheme === 'dark';
  const isDocked = docked && !expanded;

  return (
    <aside
      style={isDocked ? ({ '--wb-w': `${panelWidth}px` } as React.CSSProperties) : undefined}
      className={
        isDocked
          ? 'print:hidden fixed inset-y-14 right-0 z-40 w-full sm:w-[460px] lg:static lg:z-10 lg:w-[var(--wb-w)] shrink-0 h-[calc(100vh-3.5rem)] lg:h-full flex flex-col border-l hairline bg-[var(--bg-canvas)] shadow-2xl lg:shadow-none select-none relative'
          : 'print:hidden fixed inset-0 z-[140] flex flex-col bg-[var(--bg-canvas)] ng-fade select-none'
      }
      role={isDocked ? 'complementary' : 'dialog'}
      aria-modal={isDocked ? undefined : 'true'}
      aria-label="Study Whiteboard"
    >
      {isDocked && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize whiteboard panel"
          onPointerDown={startResize}
          className="hidden lg:block absolute -left-1 top-0 bottom-0 w-2 cursor-col-resize z-30 hover:bg-indigo-500/40 active:bg-indigo-500/60 transition-colors"
        />
      )}

      {/* Top Toolbar */}
      <div className="shrink-0 flex flex-col gap-2 px-3 py-2 border-b hairline glass-panel z-10">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-indigo-500/15 text-[var(--accent)] flex items-center justify-center shrink-0">
              <PenTool className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-bold leading-none text-[var(--text-primary)]">Whiteboard</div>
              <div className="font-mono text-[10px] text-[var(--text-muted)] truncate max-w-[170px] mt-0.5">
                {title || 'Quick Scratchpad'} · Auto-saved
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={undo}
              disabled={historyIdx === 0}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              className="p-1.5 rounded-lg border hairline text-[var(--text-body)] hover:bg-[var(--bg-hover)] disabled:opacity-35 transition cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={historyIdx >= history.length - 1}
              title="Redo (Ctrl+Y)"
              aria-label="Redo"
              className="p-1.5 rounded-lg border hairline text-[var(--text-body)] hover:bg-[var(--bg-hover)] disabled:opacity-35 transition cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleClear}
              disabled={!elements.length}
              title="Clear board (undoable)"
              aria-label="Clear board"
              className="p-1.5 rounded-lg border hairline text-[var(--text-body)] hover:text-rose-400 hover:border-rose-500/35 disabled:opacity-35 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleDownloadPng}
              title="Download as PNG"
              aria-label="Download PNG"
              className="px-2 py-1.5 rounded-lg border hairline text-[11px] font-medium text-[var(--text-body)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] flex items-center gap-1 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">PNG</span>
            </button>
            {docked && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-label={expanded ? 'Dock whiteboard to right sidebar' : 'Expand whiteboard fullscreen'}
                title={expanded ? 'Dock to side' : 'Expand fullscreen'}
                className="p-1.5 rounded-lg border hairline text-[var(--text-body)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition cursor-pointer"
              >
                {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close whiteboard"
              title="Close Whiteboard"
              className="p-1.5 rounded-lg bg-[var(--bg-hover)] text-[var(--text-primary)] hover:bg-rose-500/15 hover:text-rose-400 transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Drawing Tools Row */}
        <div className="flex items-center justify-center gap-0.5 p-1 rounded-xl border hairline bg-[var(--bg-subtle)] overflow-x-auto">
          {TOOLS.map((t) => {
            const active = tool === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTool(t.id)}
                title={`${t.label} (${t.shortcut})`}
                aria-label={t.label}
                aria-pressed={active}
                className={`p-1.5 rounded-lg transition cursor-pointer shrink-0 ${
                  active
                    ? 'bg-indigo-500 text-white shadow-sm'
                    : 'text-[var(--text-body)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.icon}
              </button>
            );
          })}
        </div>
      </div>

      {/* Canvas Stage */}
      <div ref={containerRef} className="relative flex-1 overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className={`w-full h-full block touch-none ${
            tool === 'text' ? 'cursor-text' : tool === 'eraser' ? 'cursor-cell' : 'cursor-crosshair'
          }`}
        />

        {elements.length === 0 && !draft && !textPos && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
            <div className={`text-center ${isDarkBoard ? 'text-zinc-500' : 'text-zinc-400'}`}>
              <p className="font-sketch text-xl sm:text-2xl mb-1">Sketch ideas alongside your notes</p>
              <p className="font-mono text-[10px] leading-relaxed">
                Pen (P) · Line (L) · Arrow (A) · Square (R) · Circle (O) · Text (T)
              </p>
            </div>
          </div>
        )}

        {/* Inline text input overlay */}
        {textPos && (
          <textarea
            ref={textInputRef}
            value={textValue}
            onChange={(e) => setTextValue(e.target.value)}
            onBlur={commitText}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commitText();
              }
            }}
            placeholder="Type note… (Enter)"
            rows={2}
            style={{
              left: Math.max(8, Math.min(textPos.x, Math.max(8, size.w - 220))),
              top: Math.max(8, Math.min(textPos.y, Math.max(8, size.h - 70))),
              color:
                boardTheme === 'light' && color.toUpperCase() === '#F4F4F5'
                  ? '#18181B'
                  : boardTheme === 'dark' && color.toUpperCase() === '#18181B'
                    ? '#F4F4F5'
                    : color,
              fontFamily: handwritten ? "'Patrick Hand', cursive, sans-serif" : "'Inter', sans-serif",
              fontSize: handwritten ? 26 : 20,
            }}
            className="absolute min-w-[200px] max-w-[360px] bg-transparent border border-dashed border-indigo-400/70 rounded-lg px-2 py-1 outline-none resize leading-[1.3]"
          />
        )}

        {/* Floating Bottom Style Pill */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-1rem)] overflow-x-auto">
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-full glass-panel border hairline shadow-xl">
            {/* Colors */}
            <div className="flex items-center gap-1.5 shrink-0">
              {palette.map((c) => {
                const active = color.toLowerCase() === c.toLowerCase();
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    aria-label={`Ink color ${c}`}
                    style={{ backgroundColor: c }}
                    className={`w-5 h-5 rounded-full transition cursor-pointer ${
                      active ? 'ring-2 ring-indigo-500 ring-offset-2 ring-offset-[var(--bg-surface)] scale-110' : 'opacity-80 hover:opacity-100'
                    }`}
                  />
                );
              })}
            </div>

            <span className="w-px h-5 bg-[var(--border-strong)] shrink-0" />

            {/* Stroke Widths */}
            <div className="flex items-center gap-1 shrink-0">
              {WIDTHS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWidth(w)}
                  title={`Stroke ${w}px`}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition cursor-pointer ${
                    width === w ? 'bg-indigo-500/20 text-[var(--accent)]' : 'hover:bg-[var(--bg-hover)] text-[var(--text-muted)]'
                  }`}
                >
                  <span
                    className="rounded-full bg-current"
                    style={{ width: w + 3, height: w + 3 }}
                  />
                </button>
              ))}
            </div>

            {/* Shape fill toggle */}
            {(tool === 'rect' || tool === 'circle' || tool === 'diamond') && (
              <>
                <span className="w-px h-5 bg-[var(--border-strong)] shrink-0" />
                <button
                  type="button"
                  onClick={() => setFilled((v) => !v)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition cursor-pointer shrink-0 ${
                    filled ? 'bg-indigo-500/20 text-[var(--accent)]' : 'text-[var(--text-body)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {filled ? 'Filled' : 'Outline'}
                </button>
              </>
            )}

            {/* Text font toggle */}
            {tool === 'text' && (
              <>
                <span className="w-px h-5 bg-[var(--border-strong)] shrink-0" />
                <button
                  type="button"
                  onClick={() => setHandwritten((v) => !v)}
                  className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-indigo-500/15 text-[var(--accent)] transition cursor-pointer shrink-0"
                >
                  {handwritten ? 'Handwritten' : 'Clean Sans'}
                </button>
              </>
            )}

            <span className="w-px h-5 bg-[var(--border-strong)] shrink-0" />

            {/* Background pattern */}
            <div className="flex items-center gap-0.5 shrink-0">
              {([
                { id: 'dots', label: 'Dot grid', icon: <Grid className="w-3.5 h-3.5" /> },
                { id: 'lines', label: 'Ruled lines', icon: <Rows3 className="w-3.5 h-3.5" /> },
                { id: 'blank', label: 'Blank', icon: <Square className="w-3.5 h-3.5" /> },
              ] as const).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setBg(item.id)}
                  title={item.label}
                  aria-label={item.label}
                  className={`p-1.5 rounded-full transition cursor-pointer ${
                    bg === item.id ? 'bg-indigo-500/20 text-[var(--accent)]' : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {item.icon}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                const next: ThemeMode = boardTheme === 'dark' ? 'light' : 'dark';
                setBoardTheme(next);
                setColor(next === 'dark' ? DARK_COLORS[0] : LIGHT_COLORS[0]);
              }}
              title="Toggle board light/dark"
              aria-label="Toggle board light or dark"
              className="p-1.5 rounded-full text-[var(--text-body)] hover:bg-[var(--bg-hover)] transition cursor-pointer shrink-0 icon-spin-hover"
            >
              {isDarkBoard ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
