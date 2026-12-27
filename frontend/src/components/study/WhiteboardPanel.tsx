import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Circle,
  Cloud,
  Database,
  Diamond,
  Download,
  Eraser,
  GitBranch,
  Grid,
  Hand,
  Layers,
  Maximize2,
  Minimize2,
  Minus,
  MoreHorizontal,
  MousePointer2,
  PenTool,
  Redo2,
  RotateCcw,
  Rows3,
  Server,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  User as UserIcon,
  X,
  Zap,
} from 'lucide-react';
import type { FlowRole, ThemeMode } from '../../types';
import {
  type BgPattern,
  type BoardElement,
  type BoardScope,
  type BoardViewMode,
  ENGINEERING_STENCILS,
  type Point,
  type StoredBoard,
  boardStorageKey,
  createPinnedStickyElement,
  createStencilElement,
  drawBoardElement,
  exportBoardToSvg,
  getElementBounds,
  getSceneBounds,
  importFlowDiagramToElements,
  loadAndMigrateBoard,
  moveElement,
  renderBoardSnapshotDataUrl,
  uid,
} from '../../utils/whiteboard';
import type { FlowLayoutGraph } from '../../utils/flow';

type Tool = 'select' | 'hand' | 'pen' | 'rect' | 'circle' | 'diamond' | 'line' | 'arrow' | 'text' | 'eraser';

export type BoardAction =
  | { id: number; kind: 'import_flow'; graph: FlowLayoutGraph; title: string }
  | { id: number; kind: 'pin_sticky'; title: string; text: string };

const STENCIL_ICONS: Record<string, React.ReactNode> = {
  client: <UserIcon className="w-4 h-4" />,
  load_balancer: <GitBranch className="w-4 h-4" />,
  server: <Server className="w-4 h-4" />,
  cache: <Zap className="w-4 h-4" />,
  database: <Database className="w-4 h-4" />,
  object_storage: <Cloud className="w-4 h-4" />,
  queue: <Layers className="w-4 h-4" />,
  warning: <AlertTriangle className="w-4 h-4" />,
  note: <StickyNote className="w-4 h-4" />,
};

const DARK_INKS = ['#F4F4F5', '#818CF8', '#34D399', '#FBBF24', '#FB7185', '#38BDF8'];
const LIGHT_INKS = ['#18181B', '#4F46E5', '#059669', '#D97706', '#E11D48', '#0284C7'];

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function hitElement(el: BoardElement, pt: Point, pad = 10): boolean {
  if (el.kind === 'pen') {
    if (el.points.length === 1) return Math.hypot(pt.x - el.points[0].x, pt.y - el.points[0].y) <= pad + el.width;
    for (let i = 1; i < el.points.length; i++) {
      if (distToSegment(pt, el.points[i - 1], el.points[i]) <= pad + el.width) return true;
    }
    return false;
  }
  if (el.kind === 'line' || el.kind === 'arrow') {
    return distToSegment(pt, { x: el.x1, y: el.y1 }, { x: el.x2, y: el.y2 }) <= pad + el.width;
  }
  const b = getElementBounds(el);
  return pt.x >= b.minX - pad && pt.x <= b.maxX + pad && pt.y >= b.minY - pad && pt.y <= b.maxY + pad;
}

interface WhiteboardPanelProps {
  lectureId: string;
  chapterId?: string;
  chapterIndex?: number;
  lectureTitle?: string;
  appTheme: ThemeMode;
  viewMode: BoardViewMode;
  onModeChange: (mode: BoardViewMode) => void;
  onReviewSketch?: (dataUrl: string, scopeLabel: string) => void;
  pendingAction?: BoardAction | null;
  onActionHandled?: (id: number) => void;
}

export const WhiteboardPanel: React.FC<WhiteboardPanelProps> = ({
  lectureId,
  chapterId,
  chapterIndex,
  lectureTitle,
  appTheme,
  viewMode,
  onModeChange,
  onReviewSketch,
  pendingAction,
  onActionHandled,
}) => {
  const isOpen = viewMode !== 'notes';
  const [scope, setScope] = useState<BoardScope>(chapterId ? 'chapter' : 'full');
  const activeChapterId = scope === 'chapter' ? chapterId : undefined;
  const storageKey = boardStorageKey(lectureId, scope, activeChapterId);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const shapeMenuRef = useRef<HTMLDivElement>(null);
  const saveTimerRef = useRef<number | undefined>(undefined);
  const lastActionIdRef = useRef<number | null>(null);

  const [tool, setTool] = useState<Tool>('select');
  const [lastShape, setLastShape] = useState<'rect' | 'circle' | 'diamond' | 'line'>('rect');
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [trayOpen, setTrayOpen] = useState(true);
  const [bg, setBg] = useState<BgPattern>('dots');
  const [ink, setInk] = useState(appTheme === 'dark' ? DARK_INKS[0] : LIGHT_INKS[0]);
  const [strokeWidth, setStrokeWidth] = useState(2);

  const [history, setHistory] = useState<BoardElement[][]>([[]]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('saved');
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<BoardElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 });

  const [editing, setEditing] = useState<{
    kind: 'new_text' | 'element';
    id?: string;
    x: number;
    y: number;
    value: string;
  } | null>(null);

  const dragRef = useRef<
    | { mode: 'draw' }
    | { mode: 'pan'; startClient: Point; startPan: Point }
    | { mode: 'move'; id: string; lastWorld: Point; snapshot: BoardElement[] }
    | { mode: 'erase'; dirty: boolean }
    | null
  >(null);

  const elements = history[historyIdx] || [];
  const dark = appTheme === 'dark';
  const inks = dark ? DARK_INKS : LIGHT_INKS;

  // Keep ink readable automatically when switching app theme
  useEffect(() => {
    setInk((prev) => {
      if (dark && prev.toUpperCase() === '#18181B') return '#F4F4F5';
      if (!dark && prev.toUpperCase() === '#F4F4F5') return '#18181B';
      return prev;
    });
  }, [dark]);

  // If chapter disappears (e.g., Home scratchpad), stay in full scope
  useEffect(() => {
    if (!chapterId && scope === 'chapter') setScope('full');
  }, [chapterId, scope]);

  // Close popovers on outside click
  useEffect(() => {
    const onOutside = (e: PointerEvent) => {
      if (moreMenuOpen && !moreMenuRef.current?.contains(e.target as Node)) setMoreMenuOpen(false);
      if (shapeMenuOpen && !shapeMenuRef.current?.contains(e.target as Node)) setShapeMenuOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, [moreMenuOpen, shapeMenuOpen]);

  // Load & safely migrate board when opened or scope/chapter changes
  useEffect(() => {
    if (!isOpen) {
      setHydratedKey(null);
      return;
    }
    const { board, migratedFromLegacy } = loadAndMigrateBoard(
      localStorage,
      lectureId,
      scope,
      activeChapterId,
      appTheme
    );
    setHistory([board.elements]);
    setHistoryIdx(0);
    setBg(board.bg);
    setSelectedId(null);
    setDraft(null);
    setEditing(null);
    setSaveState('saved');
    setHydratedKey(storageKey);
    if (migratedFromLegacy) {
      setNotice('Existing board migrated into Full Lecture.');
      window.setTimeout(() => setNotice(null), 4000);
    }
  }, [isOpen, storageKey, lectureId, scope, activeChapterId, appTheme]);

  // Debounced auto-save with subtle status indicator
  useEffect(() => {
    if (!isOpen || hydratedKey !== storageKey) return;
    setSaveState('saving');
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      try {
        const payload: StoredBoard = {
          elements,
          bg,
          boardTheme: appTheme,
          updatedAt: new Date().toISOString(),
        };
        localStorage.setItem(storageKey, JSON.stringify(payload));
        setSaveState('saved');
      } catch {
        setSaveState('idle');
      }
    }, 320);
    return () => window.clearTimeout(saveTimerRef.current);
  }, [isOpen, hydratedKey, storageKey, elements, bg, appTheme]);

  const commit = useCallback((next: BoardElement[]) => {
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIdx + 1);
      sliced.push(next);
      return sliced.length > 60 ? sliced.slice(sliced.length - 60) : sliced;
    });
    setHistoryIdx((idx) => Math.min(idx + 1, 59));
  }, [historyIdx]);

  const undo = useCallback(() => setHistoryIdx((i) => Math.max(0, i - 1)), []);
  const redo = useCallback(() => setHistoryIdx((i) => Math.min(history.length - 1, i + 1)), [history.length]);

  const fitScene = useCallback((list: BoardElement[] = elements) => {
    const b = getSceneBounds(list);
    if (!b || !stageSize.w || !stageSize.h) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const pad = 48;
    const bw = Math.max(120, b.maxX - b.minX);
    const bh = Math.max(100, b.maxY - b.minY);
    const nextZoom = Math.max(0.4, Math.min(1.6, Math.min((stageSize.w - pad * 2) / bw, (stageSize.h - pad * 2) / bh)));
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    setZoom(nextZoom);
    setPan({ x: stageSize.w / 2 - cx * nextZoom, y: stageSize.h / 2 - cy * nextZoom });
  }, [elements, stageSize.w, stageSize.h]);

  // Handle Edit on Board / Pin to Board external commands once active board is hydrated
  useEffect(() => {
    if (!isOpen || hydratedKey !== storageKey || !pendingAction) return;
    if (lastActionIdRef.current === pendingAction.id) return;
    lastActionIdRef.current = pendingAction.id;

    if (pendingAction.kind === 'import_flow') {
      const imported = importFlowDiagramToElements(pendingAction.graph, elements, appTheme);
      const next = [...elements, ...imported];
      commit(next);
      setTool('select');
      setNotice(`Added "${pendingAction.title}" to board.`);
      window.setTimeout(() => setNotice(null), 2600);
      window.requestAnimationFrame(() => fitScene(next));
    } else if (pendingAction.kind === 'pin_sticky') {
      const sticky = createPinnedStickyElement(pendingAction.title, pendingAction.text, elements, appTheme);
      const next = [...elements, sticky];
      commit(next);
      setSelectedId(sticky.id);
      setTool('select');
      setNotice('Pinned card to board.');
      window.setTimeout(() => setNotice(null), 2400);
      window.requestAnimationFrame(() => fitScene(next));
    }
    onActionHandled?.(pendingAction.id);
  }, [isOpen, hydratedKey, storageKey, pendingAction, elements, appTheme, commit, fitScene, onActionHandled]);

  // ResizeObserver for DPR-sharp canvas
  useEffect(() => {
    if (!isOpen || !stageRef.current) return;
    const node = stageRef.current;
    const update = () => setStageSize({ w: node.clientWidth, h: node.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(node);
    return () => ro.disconnect();
  }, [isOpen]);

  // Render scene
  useEffect(() => {
    if (!isOpen || !canvasRef.current || !stageSize.w || !stageSize.h) return;
    const canvas = canvasRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(stageSize.w * dpr);
    canvas.height = Math.round(stageSize.h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = dark ? '#0A0A0C' : '#FAF9F6';
    ctx.fillRect(0, 0, stageSize.w, stageSize.h);

    // Subtle pan/zoom-aware background grid
    if (bg === 'dots') {
      const step = 24 * zoom;
      if (step >= 8) {
        const ox = ((pan.x % step) + step) % step;
        const oy = ((pan.y % step) + step) % step;
        ctx.fillStyle = dark ? 'rgba(255,255,255,0.075)' : 'rgba(229,226,217,0.95)';
        for (let x = ox; x < stageSize.w; x += step) {
          for (let y = oy; y < stageSize.h; y += step) {
            ctx.beginPath();
            ctx.arc(x, y, 1.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    } else if (bg === 'lines') {
      const step = 30 * zoom;
      if (step >= 10) {
        const oy = ((pan.y % step) + step) % step;
        ctx.strokeStyle = dark ? 'rgba(255,255,255,0.05)' : 'rgba(79,70,229,0.09)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let y = oy; y < stageSize.h; y += step) {
          ctx.moveTo(0, y + 0.5);
          ctx.lineTo(stageSize.w, y + 0.5);
        }
        ctx.stroke();
      }
    }

    ctx.save();
    ctx.translate(pan.x, pan.y);
    ctx.scale(zoom, zoom);

    for (const el of elements) {
      drawBoardElement(ctx, el, appTheme);
      if (el.id === selectedId) {
        const b = getElementBounds(el);
        ctx.save();
        ctx.strokeStyle = dark ? '#818CF8' : '#4F46E5';
        ctx.lineWidth = 1.5 / zoom;
        ctx.setLineDash([5 / zoom, 4 / zoom]);
        ctx.strokeRect(b.minX - 5, b.minY - 5, b.maxX - b.minX + 10, b.maxY - b.minY + 10);
        ctx.restore();
      }
    }
    if (draft) drawBoardElement(ctx, draft, appTheme);
    ctx.restore();
  }, [isOpen, stageSize, elements, draft, selectedId, bg, appTheme, dark, pan, zoom]);

  useEffect(() => {
    if (editing) {
      const t = window.setTimeout(() => editorRef.current?.focus(), 12);
      return () => window.clearTimeout(t);
    }
  }, [editing]);

  const toWorld = (clientX: number, clientY: number): Point => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: (clientX - rect.left - pan.x) / zoom, y: (clientY - rect.top - pan.y) / zoom };
  };

  const commitEditor = useCallback(() => {
    if (!editing) return;
    const val = editing.value.trim();
    if (editing.kind === 'new_text' && val) {
      commit([
        ...elements,
        {
          id: uid('txt'),
          kind: 'text',
          x: editing.x,
          y: editing.y,
          text: val,
          color: ink,
          width: 2,
          fontSize: 22,
          handwritten: true,
        },
      ]);
    } else if (editing.kind === 'element' && editing.id && val) {
      commit(
        elements.map((el) => {
          if (el.id !== editing.id) return el;
          if (el.kind === 'stencil') return { ...el, label: val };
          if (el.kind === 'sticky' || el.kind === 'text') return { ...el, text: val };
          return el;
        })
      );
    }
    setEditing(null);
  }, [editing, elements, ink, commit]);

  // Safe keyboard guard — suppress shortcuts whenever typing anywhere
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (editing) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setEditing(null);
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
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
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        commit(elements.filter((el) => el.id !== selectedId));
        setSelectedId(null);
        return;
      }
      if (e.key === 'Escape' && viewMode === 'full') {
        e.preventDefault();
        onModeChange('split');
        return;
      }
      if (mod || e.altKey) return;
      const map: Record<string, Tool> = {
        v: 'select',
        h: 'hand',
        p: 'pen',
        r: 'rect',
        o: 'circle',
        d: 'diamond',
        l: 'line',
        a: 'arrow',
        t: 'text',
        e: 'eraser',
      };
      const matched = map[e.key.toLowerCase()];
      if (matched) setTool(matched);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, editing, selectedId, elements, commit, undo, redo, viewMode, onModeChange]);

  const handleInsertStencil = (role: FlowRole) => {
    const cx = (stageSize.w / 2 - pan.x) / zoom;
    const cy = (stageSize.h / 2 - pan.y) / zoom;
    const jitter = (elements.length % 5) * 18 - 36;
    const el = createStencilElement(role, cx + jitter, cy + jitter, appTheme);
    commit([...elements, el]);
    setSelectedId(el.id);
    setTool('select');
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (editing) {
      commitEditor();
      return;
    }
    const world = toWorld(e.clientX, e.clientY);

    if (e.button === 1 || tool === 'hand') {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = { mode: 'pan', startClient: { x: e.clientX, y: e.clientY }, startPan: { ...pan } };
      return;
    }
    if (e.button !== 0) return;

    if (tool === 'text') {
      setEditing({ kind: 'new_text', x: world.x, y: world.y, value: '' });
      return;
    }

    if (tool === 'select') {
      const hit = [...elements].reverse().find((el) => el.kind !== 'zone' && hitElement(el, world))
        ?? [...elements].reverse().find((el) => hitElement(el, world));
      setSelectedId(hit?.id || null);
      if (hit) {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { mode: 'move', id: hit.id, lastWorld: world, snapshot: elements };
      }
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === 'eraser') {
      const hit = [...elements].reverse().find((el) => hitElement(el, world));
      if (hit) {
        commit(elements.filter((el) => el.id !== hit.id));
        dragRef.current = { mode: 'erase', dirty: true };
      } else {
        dragRef.current = { mode: 'erase', dirty: false };
      }
      return;
    }

    dragRef.current = { mode: 'draw' };
    if (tool === 'pen') {
      setDraft({ id: uid('pen'), kind: 'pen', color: ink, width: strokeWidth + 1, points: [world] });
    } else {
      setDraft({
        id: uid('sh'),
        kind: tool,
        color: ink,
        width: strokeWidth,
        filled: false,
        x1: world.x,
        y1: world.y,
        x2: world.x,
        y2: world.y,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.mode === 'pan') {
      setPan({ x: drag.startPan.x + (e.clientX - drag.startClient.x), y: drag.startPan.y + (e.clientY - drag.startClient.y) });
      return;
    }
    const world = toWorld(e.clientX, e.clientY);
    if (drag.mode === 'move') {
      const dx = world.x - drag.lastWorld.x;
      const dy = world.y - drag.lastWorld.y;
      drag.lastWorld = world;
      setHistory((prev) => {
        const copy = [...prev];
        copy[historyIdx] = (copy[historyIdx] || []).map((el) => (el.id === drag.id ? moveElement(el, dx, dy) : el));
        return copy;
      });
      return;
    }
    if (drag.mode === 'erase') {
      const hit = [...elements].reverse().find((el) => hitElement(el, world));
      if (hit) {
        const next = elements.filter((el) => el.id !== hit.id);
        setHistory((prev) => {
          const copy = [...prev];
          if (!drag.dirty) {
            const sliced = copy.slice(0, historyIdx + 1);
            sliced.push(next);
            return sliced.length > 60 ? sliced.slice(sliced.length - 60) : sliced;
          }
          copy[historyIdx] = next;
          return copy;
        });
        if (!drag.dirty) {
          setHistoryIdx((idx) => Math.min(idx + 1, 59));
          drag.dirty = true;
        }
      }
      return;
    }
    setDraft((prev) => {
      if (!prev) return null;
      if (prev.kind === 'pen') return { ...prev, points: [...prev.points, world] };
      if (prev.kind === 'line' || prev.kind === 'arrow' || prev.kind === 'rect' || prev.kind === 'circle' || prev.kind === 'diamond') {
        let x2 = world.x;
        let y2 = world.y;
        if (e.shiftKey && (prev.kind === 'rect' || prev.kind === 'circle')) {
          const side = Math.max(Math.abs(x2 - prev.x1), Math.abs(y2 - prev.y1));
          x2 = prev.x1 + (x2 >= prev.x1 ? side : -side);
          y2 = prev.y1 + (y2 >= prev.y1 ? side : -side);
        }
        return { ...prev, x2, y2 };
      }
      return prev;
    });
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (drag.mode === 'draw' && draft) {
      const tiny =
        draft.kind !== 'pen' &&
        draft.kind !== 'text' &&
        draft.kind !== 'stencil' &&
        draft.kind !== 'sticky' &&
        draft.kind !== 'zone' &&
        Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) < 4;
      if (!tiny) commit([...elements, draft]);
      setDraft(null);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const world = toWorld(e.clientX, e.clientY);
    const hit = [...elements].reverse().find((el) => (el.kind === 'text' || el.kind === 'stencil' || el.kind === 'sticky') && hitElement(el, world));
    if (hit && (hit.kind === 'text' || hit.kind === 'stencil' || hit.kind === 'sticky')) {
      setEditing({
        kind: 'element',
        id: hit.id,
        x: hit.x + 8,
        y: hit.y + 8,
        value: hit.kind === 'stencil' ? hit.label : hit.text,
      });
    } else {
      setEditing({ kind: 'new_text', x: world.x, y: world.y, value: '' });
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      setZoom((z) => Math.max(0.4, Math.min(2.6, z * factor)));
    } else {
      setPan((p) => ({ x: p.x - e.deltaX, y: p.y - e.deltaY }));
    }
  };

  const handleExportPng = () => {
    setMoreMenuOpen(false);
    const url = renderBoardSnapshotDataUrl(elements, bg, appTheme, 1600) || canvasRef.current?.toDataURL('image/png');
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `notesgen-board-${scope}.png`;
    a.click();
  };

  const handleExportSvg = () => {
    setMoreMenuOpen(false);
    const svg = exportBoardToSvg(elements, bg, appTheme);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `notesgen-board-${scope}.svg`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleReviewClick = () => {
    const dataUrl = renderBoardSnapshotDataUrl(elements, bg, appTheme, 1280);
    if (!dataUrl) {
      setNotice('Draw or pin something on the board first.');
      window.setTimeout(() => setNotice(null), 2400);
      return;
    }
    const label = scope === 'chapter' && chapterIndex !== undefined ? `Chapter ${chapterIndex + 1}` : lectureTitle || 'Full Lecture';
    onReviewSketch?.(dataUrl, label);
  };

  if (!isOpen) return null;

  const isShapeActive = tool === 'rect' || tool === 'circle' || tool === 'diamond' || tool === 'line';
  const activeShapeIcon =
    lastShape === 'circle' ? <Circle className="w-4 h-4" /> :
    lastShape === 'diamond' ? <Diamond className="w-4 h-4" /> :
    lastShape === 'line' ? <Minus className="w-4 h-4" /> :
    <Square className="w-4 h-4" />;

  return (
    <aside
      aria-label="Study Whiteboard"
      className="print:hidden h-full w-full flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden select-none"
    >
      {/* Clean Single-Row Board Header */}
      <div className="shrink-0 h-12 px-3 border-b hairline glass-panel flex items-center justify-between gap-2 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <div className="inline-flex p-0.5 rounded-lg border hairline bg-[var(--bg-subtle)] text-[11px] font-medium shrink-0">
            {chapterId && (
              <button
                type="button"
                onClick={() => setScope('chapter')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer whitespace-nowrap ${
                  scope === 'chapter'
                    ? 'bg-indigo-500 text-white shadow-sm'
                    : 'text-[var(--text-body)] hover:text-[var(--text-primary)]'
                }`}
              >
                This Chapter{typeof chapterIndex === 'number' ? ` (Ch ${chapterIndex + 1})` : ''}
              </button>
            )}
            <button
              type="button"
              onClick={() => setScope('full')}
              className={`px-2.5 py-1 rounded-md transition cursor-pointer whitespace-nowrap ${
                scope === 'full'
                  ? 'bg-indigo-500 text-white shadow-sm'
                  : 'text-[var(--text-body)] hover:text-[var(--text-primary)]'
              }`}
            >
              Full Lecture
            </button>
          </div>

          <span className="hidden sm:inline-flex items-center gap-1.5 font-mono text-[10px] text-[var(--text-muted)] shrink-0">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                saveState === 'saving' ? 'bg-amber-400 animate-pulse' : 'bg-emerald-500'
              }`}
            />
            {saveState === 'saving' ? 'Saving…' : 'Saved'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onReviewSketch && (
            <button
              type="button"
              onClick={handleReviewClick}
              className="px-2.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-[11px] font-semibold flex items-center gap-1.5 transition cursor-pointer icon-spark-hover"
              title="Send board snapshot to Ask AI for critique"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Review Sketch</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onModeChange(viewMode === 'full' ? 'split' : 'full')}
            aria-label={viewMode === 'full' ? 'Return to split view' : 'Expand board fullscreen'}
            title={viewMode === 'full' ? 'Back to Split' : 'Expand Full'}
            className="p-1.5 rounded-lg border hairline text-[var(--text-body)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            {viewMode === 'full' ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => onModeChange('notes')}
            aria-label="Close whiteboard"
            title="Close Board"
            className="p-1.5 rounded-lg bg-[var(--bg-hover)] text-[var(--text-primary)] hover:bg-rose-500/15 hover:text-rose-400 transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Canvas Stage */}
      <div ref={stageRef} className="relative flex-1 overflow-hidden overscroll-none">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={handleDoubleClick}
          onWheel={handleWheel}
          className={`w-full h-full block touch-none ${
            tool === 'hand' ? 'cursor-grab active:cursor-grabbing' :
            tool === 'text' ? 'cursor-text' :
            tool === 'eraser' ? 'cursor-cell' :
            tool === 'select' ? 'cursor-default' :
            'cursor-crosshair'
          }`}
        />

        {/* Subtle toast notice */}
        {notice && (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-full glass-panel border hairline shadow-lg text-[11px] font-medium text-[var(--text-primary)] animate-enter">
            {notice}
          </div>
        )}

        {/* Collapsible Engineering Stencil Tray */}
        <div className="absolute left-3 top-1/2 -translate-y-1/2 z-20 flex items-center gap-1">
          {trayOpen && (
            <div className="p-1.5 rounded-2xl glass-panel border hairline shadow-xl flex flex-col gap-1">
              {ENGINEERING_STENCILS.map((s) => {
                const tint = dark ? s.colorDark : s.colorLight;
                return (
                  <button
                    key={s.role}
                    type="button"
                    onClick={() => handleInsertStencil(s.role)}
                    title={`Insert ${s.label}`}
                    aria-label={`Insert ${s.label}`}
                    style={{ color: tint }}
                    className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-[var(--bg-hover)] transition cursor-pointer"
                  >
                    {STENCIL_ICONS[s.role]}
                  </button>
                );
              })}
            </div>
          )}
          <button
            type="button"
            onClick={() => setTrayOpen((v) => !v)}
            aria-label={trayOpen ? 'Collapse stencils' : 'Show engineering stencils'}
            title={trayOpen ? 'Hide Stencils' : 'Engineering Stencils'}
            className="w-5 h-10 rounded-lg glass-panel border hairline text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition cursor-pointer"
          >
            {trayOpen ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Empty-state hint */}
        {elements.length === 0 && !draft && !editing && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-12">
            <div className={`text-center ${dark ? 'text-zinc-500' : 'text-zinc-400'}`}>
              <p className="font-sketch text-xl sm:text-2xl mb-1">Sketch ideas or drop a stencil</p>
              <p className="font-mono text-[10px]">
                Double-click to type · Click any card&apos;s Pin icon to bring notes here
              </p>
            </div>
          </div>
        )}

        {/* Inline text editor */}
        {editing && (
          <textarea
            ref={editorRef}
            value={editing.value}
            onChange={(e) => setEditing((prev) => (prev ? { ...prev, value: e.target.value } : null))}
            onBlur={commitEditor}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commitEditor();
              }
            }}
            rows={2}
            placeholder="Type label… (Enter)"
            style={{
              left: Math.max(12, Math.min(editing.x * zoom + pan.x, Math.max(12, stageSize.w - 220))),
              top: Math.max(12, Math.min(editing.y * zoom + pan.y, Math.max(12, stageSize.h - 80))),
              color: dark ? '#F4F4F5' : '#18181B',
            }}
            className="absolute min-w-[180px] max-w-[300px] bg-[var(--bg-card-solid)] border border-indigo-500 rounded-lg px-2.5 py-1.5 font-sketch text-lg outline-none shadow-lg resize z-30"
          />
        )}

        {/* Minimal Floating Bottom Pill Toolbar */}
        <div className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 sm:gap-2 max-w-[calc(100%-0.75rem)]">
          <div className="flex items-center gap-0.5 px-1.5 sm:px-2 py-1 sm:py-1.5 rounded-full glass-panel border hairline shadow-2xl">
      <button
        type="button"
        onClick={() => setTool('select')}
        title="Select (V)"
        aria-label="Select"
        aria-pressed={tool === 'select'}
        className={`p-1.5 sm:p-1.5 sm:p-2 rounded-full transition cursor-pointer ${tool === 'select' ? 'bg-indigo-500 text-white' : 'text-[var(--text-body)] hover:bg-[var(--bg-hover)]'}`}
      >
              <MousePointer2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTool('pen')}
              title="Pen (P)"
              aria-label="Pen"
              aria-pressed={tool === 'pen'}
              className={`p-1.5 sm:p-2 rounded-full transition cursor-pointer ${tool === 'pen' ? 'bg-indigo-500 text-white' : 'text-[var(--text-body)] hover:bg-[var(--bg-hover)]'}`}
            >
              <PenTool className="w-3.5 h-3.5" />
            </button>

            <div ref={shapeMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setTool(lastShape);
                  setShapeMenuOpen((v) => !v);
                }}
                title="Shapes (R/O/D/L)"
                aria-label="Shapes"
                aria-pressed={isShapeActive}
                className={`p-1.5 sm:p-2 rounded-full transition cursor-pointer ${isShapeActive ? 'bg-indigo-500 text-white' : 'text-[var(--text-body)] hover:bg-[var(--bg-hover)]'}`}
              >
                {activeShapeIcon}
              </button>
              {shapeMenuOpen && (
                <div className="absolute bottom-11 left-1/2 -translate-x-1/2 p-1.5 rounded-xl elevated-card flex items-center gap-1 z-30">
                  {([
                    { id: 'rect', label: 'Square / Rect', icon: <Square className="w-3.5 h-3.5" /> },
                    { id: 'circle', label: 'Circle / Ellipse', icon: <Circle className="w-3.5 h-3.5" /> },
                    { id: 'diamond', label: 'Diamond', icon: <Diamond className="w-3.5 h-3.5" /> },
                    { id: 'line', label: 'Line', icon: <Minus className="w-3.5 h-3.5" /> },
                  ] as const).map((sh) => (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => {
                        setLastShape(sh.id);
                        setTool(sh.id);
                        setShapeMenuOpen(false);
                      }}
                      title={sh.label}
                      className={`p-1.5 rounded-lg cursor-pointer transition ${tool === sh.id ? 'bg-indigo-500 text-white' : 'text-[var(--text-body)] hover:bg-[var(--bg-hover)]'}`}
                    >
                      {sh.icon}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setTool('arrow')}
              title="Arrow (A)"
              aria-label="Arrow"
              aria-pressed={tool === 'arrow'}
              className={`p-1.5 sm:p-2 rounded-full transition cursor-pointer ${tool === 'arrow' ? 'bg-indigo-500 text-white' : 'text-[var(--text-body)] hover:bg-[var(--bg-hover)]'}`}
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTool('text')}
              title="Text (T)"
              aria-label="Text"
              aria-pressed={tool === 'text'}
              className={`p-1.5 sm:p-2 rounded-full transition cursor-pointer ${tool === 'text' ? 'bg-indigo-500 text-white' : 'text-[var(--text-body)] hover:bg-[var(--bg-hover)]'}`}
            >
              <Type className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTool('eraser')}
              title="Eraser (E)"
              aria-label="Eraser"
              aria-pressed={tool === 'eraser'}
              className={`p-1.5 sm:p-2 rounded-full transition cursor-pointer ${tool === 'eraser' ? 'bg-indigo-500 text-white' : 'text-[var(--text-body)] hover:bg-[var(--bg-hover)]'}`}
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-5 bg-[var(--border-strong)] mx-1" />

            <button
              type="button"
              onClick={undo}
              disabled={historyIdx === 0}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              className="p-1.5 sm:p-2 rounded-full text-[var(--text-body)] hover:bg-[var(--bg-hover)] disabled:opacity-35 transition cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={historyIdx >= history.length - 1}
              title="Redo (Ctrl+Y)"
              aria-label="Redo"
              className="p-1.5 sm:p-2 rounded-full text-[var(--text-body)] hover:bg-[var(--bg-hover)] disabled:opacity-35 transition cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>

            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setMoreMenuOpen((v) => !v)}
                aria-label="More board actions"
                title="More actions"
                className="p-1.5 sm:p-2 rounded-full text-[var(--text-body)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>
              {moreMenuOpen && (
                <div className="absolute bottom-11 right-0 w-52 p-2 rounded-2xl elevated-card space-y-1 text-xs z-30">
                  <button
                    type="button"
                    onClick={() => { setTool('hand'); setMoreMenuOpen(false); }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                  >
                    <Hand className="w-3.5 h-3.5" /> Hand / Pan Tool (H)
                  </button>
                  <button
                    type="button"
                    onClick={() => { fitScene(); setMoreMenuOpen(false); }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset Zoom / Fit
                  </button>
                  <div className="px-2.5 py-1.5 flex items-center justify-between border-y hairline my-1">
                    <span className="text-[11px] text-[var(--text-muted)]">Grid</span>
                    <div className="flex items-center gap-1">
                      {([
                        { id: 'dots', icon: <Grid className="w-3.5 h-3.5" /> },
                        { id: 'lines', icon: <Rows3 className="w-3.5 h-3.5" /> },
                        { id: 'blank', icon: <Square className="w-3.5 h-3.5" /> },
                      ] as const).map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => setBg(g.id)}
                          aria-label={`Grid ${g.id}`}
                          className={`p-1 rounded cursor-pointer ${bg === g.id ? 'bg-indigo-500/20 text-[var(--accent)]' : 'text-[var(--text-muted)]'}`}
                        >
                          {g.icon}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="px-2.5 py-1 flex items-center justify-between">
                    <span className="text-[11px] text-[var(--text-muted)]">Ink</span>
                    <div className="flex items-center gap-1">
                      {inks.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setInk(c)}
                          aria-label={`Ink ${c}`}
                          style={{ backgroundColor: c }}
                          className={`w-4 h-4 rounded-full cursor-pointer ${ink.toLowerCase() === c.toLowerCase() ? 'ring-2 ring-indigo-500' : ''}`}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="px-2.5 py-1 flex items-center justify-between">
                    <span className="text-[11px] text-[var(--text-muted)]">Stroke</span>
                    <div className="flex items-center gap-1">
                      {[1.5, 2, 4].map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => setStrokeWidth(w)}
                          className={`px-2 py-0.5 rounded font-mono text-[10px] cursor-pointer ${strokeWidth === w ? 'bg-indigo-500/20 text-[var(--accent)]' : 'text-[var(--text-muted)]'}`}
                        >
                          {w}px
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="border-t hairline pt-1 space-y-0.5">
                    <button
                      type="button"
                      onClick={handleExportPng}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                    >
                      <Download className="w-3.5 h-3.5" /> Export PNG
                    </button>
                    <button
                      type="button"
                      onClick={handleExportSvg}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                    >
                      <Download className="w-3.5 h-3.5" /> Export SVG
                    </button>
                    <button
                      type="button"
                      disabled={!elements.length}
                      onClick={() => {
                        commit([]);
                        setSelectedId(null);
                        setMoreMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-rose-500/12 text-rose-400 disabled:opacity-40 cursor-pointer text-left"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Clear Board
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Compact Zoom Pill */}
          <div className="hidden sm:flex items-center gap-1 px-2 py-1.5 rounded-full glass-panel border hairline shadow-xl font-mono text-[11px] text-[var(--text-body)]">
            <button type="button" onClick={() => setZoom((z) => Math.max(0.4, z - 0.15))} aria-label="Zoom out" className="px-1 hover:text-[var(--text-primary)] cursor-pointer">−</button>
            <button type="button" onClick={() => fitScene()} title="Fit to screen" className="w-10 text-center tabular-nums hover:text-[var(--text-primary)] cursor-pointer">{Math.round(zoom * 100)}%</button>
            <button type="button" onClick={() => setZoom((z) => Math.min(2.6, z + 0.15))} aria-label="Zoom in" className="px-1 hover:text-[var(--text-primary)] cursor-pointer">+</button>
          </div>
        </div>
      </div>
    </aside>
  );
};
