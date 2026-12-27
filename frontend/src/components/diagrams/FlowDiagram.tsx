import { useEffect, useId, useMemo, useRef, useState } from 'react';
import rough from 'roughjs';
import type { PathInfo } from 'roughjs/bin/core';
import { Maximize, Minus, Pencil, PenTool, Plus, RefreshCw, Shapes, Workflow, X } from 'lucide-react';
import type { ContentBlock, ThemeMode } from '../../types';
import { layoutFlow, type FlowLayoutEdge, type FlowLayoutGraph, type FlowLayoutGroup, type FlowLayoutNode } from '../../utils/flow';
import { ROLE_ICON_PATHS, ROLE_PALETTE, stableSeed } from '../../utils/flowTheme';
import { stripListPrefix } from '../../utils/noteQuality';
import { RichInlineText } from '../notes/RichInlineText';

const SKETCH_FONT = "'Patrick Hand', cursive, sans-serif";
const CLEAN_FONT = "'Inter', sans-serif";
const MONO_FONT = "'JetBrains Mono', monospace";

export function FlowAction({ generate, redraw = false }: { generate: () => Promise<void>; redraw?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const Icon = redraw ? RefreshCw : Workflow;
  return <div className="print:hidden flex flex-wrap items-center gap-2 text-xs">
    <button type="button" className="flex items-center gap-1.5 rounded-lg border border-[var(--ng-border)] px-3 py-2 font-semibold text-[var(--ng-accent)] disabled:opacity-60"
      disabled={busy} onClick={async () => {
        setBusy(true);
        setError('');
        try { await generate(); }
        catch (e) { setError(e instanceof Error ? e.message : 'Try again later.'); }
        finally { setBusy(false); }
      }}>
      <Icon size={15} />{busy ? 'Drawing…' : redraw ? 'Regenerate flow' : 'Generate flow diagram'}
    </button>
    <span className="text-[var(--ng-muted)]">Uses 1 tutor question</span>
    {error && <span role="alert">{error}</span>}
  </div>;
}

function RoughPaths({ paths, dash }: { paths: PathInfo[]; dash?: string }) {
  return <>
    {paths.map((p, idx) => (
      <path
        key={idx}
        d={p.d}
        fill={p.fill || 'none'}
        stroke={p.stroke || 'none'}
        strokeWidth={p.strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={dash}
      />
    ))}
  </>;
}

function roundedRectPath(x: number, y: number, w: number, h: number, r = 12): string {
  const cr = Math.min(r, w / 2, h / 2);
  return `M${x + cr},${y} H${x + w - cr} Q${x + w},${y} ${x + w},${y + cr} V${y + h - cr} Q${x + w},${y + h} ${x + w - cr},${y + h} H${x + cr} Q${x},${y + h} ${x},${y + h - cr} V${y + cr} Q${x},${y} ${x + cr},${y} Z`;
}

function edgeMidpoint(points: Array<{ x: number; y: number }>) {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0];
  let total = 0;
  const segs: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const len = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    segs.push(len);
    total += len;
  }
  let target = total * 0.5;
  for (let i = 0; i < segs.length; i++) {
    if (target <= segs[i] || i === segs.length - 1) {
      const t = segs[i] > 0 ? target / segs[i] : 0;
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * t,
        y: points[i].y + (points[i + 1].y - points[i].y) * t,
      };
    }
    target -= segs[i];
  }
  return points[Math.floor(points.length / 2)];
}

function smoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length < 2) return '';
  if (points.length === 2) {
    const [a, b] = points;
    const midY = (a.y + b.y) / 2;
    return `M${a.x},${a.y} C${a.x},${midY} ${b.x},${midY} ${b.x},${b.y}`;
  }
  let d = `M${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i];
    const next = points[i + 1];
    const mx = (prev.x + next.x) / 2;
    const my = (prev.y + next.y) / 2;
    d += ` Q${prev.x},${prev.y} ${mx},${my}`;
  }
  const last = points[points.length - 1];
  d += ` L${last.x},${last.y}`;
  return d;
}

export function FlowDiagram({ flow, title, theme, generate, onEditOnBoard }: {
  flow: NonNullable<ContentBlock['flow']>;
  title: string;
  theme: ThemeMode;
  generate?: () => Promise<void>;
  onEditOnBoard?: (graph: FlowLayoutGraph, title: string) => void;
}) {
  const [graph, setGraph] = useState<Awaited<ReturnType<typeof layoutFlow>>>();
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [sketch, setSketch] = useState(true);
  const [exportError, setExportError] = useState('');
  const patternId = 'ng-flow-grid-' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const dialog = useRef<HTMLDialogElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const dark = theme === 'dark';
  const palette = ROLE_PALETTE[theme];

  useEffect(() => {
    let active = true;
    setGraph(undefined);
    setFailed(false);
    setZoom(1);
    setExportError('');
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = `600 17px 'Patrick Hand', Arial, sans-serif`;
    layoutFlow(flow.nodes, (text) => ctx.measureText(text).width)
      .then((result) => { if (active) setGraph(result); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [flow]);

  const roughData = useMemo(() => {
    if (!graph || !sketch) return null;
    const gen = rough.generator();
    const groupPaths = new Map<string, PathInfo[]>();
    const nodePaths = new Map<string, PathInfo[]>();
    const edgePaths = new Map<string, PathInfo[]>();

    for (const g of graph.groups) {
      const drawable = gen.path(roundedRectPath(g.x, g.y, g.width, g.height, 16), {
        seed: g.seed,
        roughness: 1.1,
        bowing: 0.7,
        stroke: dark ? 'rgba(161, 161, 170, 0.45)' : 'rgba(82, 82, 91, 0.4)',
        strokeWidth: 1.35,
        fill: dark ? 'rgba(255, 255, 255, 0.02)' : 'rgba(24, 24, 27, 0.02)',
        fillStyle: 'solid',
        disableMultiStroke: true,
      });
      groupPaths.set(g.label, gen.toPaths(drawable));
    }

    for (const n of graph.children) {
      const style = palette[n.role];
      if (n.role === 'database') {
        const capH = 14;
        const body = gen.path(
          `M0,${capH / 2} V${n.height - capH / 2} A${n.width / 2},${capH / 2} 0 0 0 ${n.width},${n.height - capH / 2} V${capH / 2} Z`,
          {
            seed: n.seed,
            roughness: 0.9,
            bowing: 0.6,
            fill: style.fill,
            fillStyle: 'solid',
            stroke: style.stroke,
            strokeWidth: 1.9,
          }
        );
        const cap = gen.ellipse(n.width / 2, capH / 2, n.width, capH, {
          seed: n.seed + 17,
          roughness: 0.8,
          fill: style.fill,
          fillStyle: 'solid',
          stroke: style.stroke,
          strokeWidth: 1.9,
        });
        nodePaths.set(n.id, [...gen.toPaths(body), ...gen.toPaths(cap)]);
      } else {
        const drawable = gen.path(roundedRectPath(0, 0, n.width, n.height, n.role === 'note' ? 6 : 13), {
          seed: n.seed,
          roughness: 1.0,
          bowing: 0.85,
          fill: style.fill,
          fillStyle: 'solid',
          stroke: style.stroke,
          strokeWidth: 1.9,
        });
        nodePaths.set(n.id, gen.toPaths(drawable));
      }
    }

    for (const e of graph.edges) {
      for (const s of e.sections || []) {
        const pts = [s.startPoint, ...(s.bendPoints || []), s.endPoint];
        const curve = gen.curve(
          pts.map((p) => [p.x, p.y] as [number, number]),
          {
            seed: stableSeed(e.id + ':' + s.id),
            roughness: 0.75,
            bowing: 0.6,
            stroke: dark ? '#A1A1AA' : '#52525B',
            strokeWidth: 1.8,
            disableMultiStroke: true,
          }
        );
        edgePaths.set(s.id, gen.toPaths(curve));
      }
    }

    return { groupPaths, nodePaths, edgePaths };
  }, [graph, palette, sketch, dark]);

  function download(png: boolean) {
    if (!svg.current || !graph) return;
    setExportError('');
    const safeName = (title || 'flow').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'flow';
    const link = document.createElement('a');
    link.download = `${safeName}.${png ? 'png' : 'svg'}`;
    const serialized = new XMLSerializer().serializeToString(svg.current);
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(serialized);
    if (!png) { link.href = url; link.click(); return; }
    const image = new Image();
    image.onerror = () => setExportError('Could not export PNG in this browser. Try SVG instead.');
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(graph.width * 2);
        canvas.height = Math.ceil(graph.height * 2);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable');
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        link.href = canvas.toDataURL('image/png');
        link.click();
      } catch {
        setExportError('Could not export PNG in this browser. Try SVG instead.');
      }
    };
    image.src = url;
  }

  function renderGroup(g: FlowLayoutGroup) {
    const labelColor = dark ? '#A1A1AA' : '#52525B';
    const labelBg = dark ? '#111115' : '#FAF9F6';
    const labelWidth = Math.max(66, g.label.length * 7.2 + 18);
    const sketchPaths = roughData?.groupPaths.get(g.label);
    return (
      <g key={'group-' + g.label}>
        {sketchPaths ? (
          <RoughPaths paths={sketchPaths} dash="7 5" />
        ) : (
          <rect
            x={g.x}
            y={g.y}
            width={g.width}
            height={g.height}
            rx="14"
            fill={dark ? 'rgba(255,255,255,0.02)' : 'rgba(24,24,27,0.02)'}
            stroke={dark ? 'rgba(161,161,170,0.38)' : 'rgba(82,82,91,0.35)'}
            strokeWidth="1.35"
            strokeDasharray="6 5"
          />
        )}
        <rect x={g.x + 12} y={g.y - 10} width={labelWidth} height="20" rx="6" fill={labelBg} />
        <text
          x={g.x + 21}
          y={g.y + 4}
          fill={labelColor}
          fontSize="11"
          fontWeight="600"
          fontFamily={MONO_FONT}
          letterSpacing="0.04em"
        >
          {g.label.toUpperCase()}
        </text>
      </g>
    );
  }

  function renderEdge(e: FlowLayoutEdge) {
    const lineColor = dark ? '#A1A1AA' : '#52525B';
    const pillBg = dark ? '#18181E' : '#FFFFFF';
    const pillBorder = dark ? '#2E2E3A' : '#E5E2D9';
    const pillText = dark ? '#E4E4E7' : '#27272A';
    return (e.sections || []).map((s) => {
      const points = [s.startPoint, ...(s.bendPoints || []), s.endPoint];
      const prev = points[points.length - 2] ?? s.startPoint;
      const { x, y } = s.endPoint;
      const angle = Math.atan2(y - prev.y, x - prev.x) * (180 / Math.PI) - 90;
      const sketchPaths = roughData?.edgePaths.get(s.id);
      const mid = e.label ? edgeMidpoint(points) : null;
      const pillW = e.label ? Math.max(44, e.label.length * (sketch ? 7.2 : 6.7) + 18) : 0;

      return (
        <g key={s.id}>
          {sketchPaths ? (
            <RoughPaths paths={sketchPaths} />
          ) : (
            <path d={smoothPath(points)} stroke={lineColor} strokeWidth="1.75" fill="none" strokeLinecap="round" />
          )}
          <path d="M0 0l-5 -9h10Z" fill={lineColor} transform={`translate(${x} ${y}) rotate(${angle})`} />
          {e.label && mid && (
            <g transform={`translate(${mid.x} ${mid.y})`}>
              <rect
                x={-pillW / 2}
                y={-11}
                width={pillW}
                height={22}
                rx={11}
                fill={pillBg}
                stroke={pillBorder}
                strokeWidth="1.2"
              />
              <text
                x="0"
                y={sketch ? 4.5 : 4}
                textAnchor="middle"
                fill={pillText}
                fontSize={sketch ? 13 : 11}
                fontWeight="600"
                fontFamily={sketch ? SKETCH_FONT : CLEAN_FONT}
              >
                {e.label}
              </text>
            </g>
          )}
        </g>
      );
    });
  }

  function renderNode(n: FlowLayoutNode) {
    const style = palette[n.role];
    const ink = dark ? '#F4F4F5' : '#18181B';
    const muted = dark ? '#B4B4BD' : '#52525B';
    const sketchPaths = roughData?.nodePaths.get(n.id);
    const topOffset = n.role === 'database' ? 14 : 6;
    const iconY = topOffset + 7;
    const badgeW = n.badge ? Math.max(36, n.badge.length * 6.4 + 14) : 0;
    const titleStartY = topOffset + (n.badge ? 39 : 25);
    const titleLineH = 20;
    const detailStartY = titleStartY + n.title.length * titleLineH + 2;
    const iconPaths = ROLE_ICON_PATHS[n.role];

    return (
      <g key={n.id} transform={`translate(${n.x} ${n.y})`}>
        {sketchPaths ? (
          <RoughPaths paths={sketchPaths} />
        ) : n.role === 'database' ? (
          <g>
            <path
              d={`M0,7 V${n.height - 7} A${n.width / 2},7 0 0 0 ${n.width},${n.height - 7} V7 Z`}
              fill={style.fill}
              stroke={style.stroke}
              strokeWidth="1.8"
            />
            <ellipse cx={n.width / 2} cy={7} rx={n.width / 2} ry={7} fill={style.fill} stroke={style.stroke} strokeWidth="1.8" />
          </g>
        ) : (
          <rect width={n.width} height={n.height} rx={n.role === 'note' ? 6 : 12} fill={style.fill} stroke={style.stroke} strokeWidth="1.8" />
        )}

        {/* Role icon badge */}
        <g transform={`translate(10 ${iconY})`}>
          <rect width="22" height="22" rx="6" fill={style.iconBg} />
          <g
            transform="translate(4 4) scale(0.5833)"
            fill="none"
            stroke={style.iconColor}
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {iconPaths.map((d, i) => <path key={i} d={d} />)}
          </g>
        </g>

        {/* Optional mono metadata pill */}
        {n.badge && (
          <g transform={`translate(${n.width - badgeW - 10} ${iconY + 2})`}>
            <rect width={badgeW} height="18" rx="9" fill={style.badgeBg} stroke={style.badgeBorder} strokeWidth="1" />
            <text
              x={badgeW / 2}
              y="12.5"
              textAnchor="middle"
              fill={style.badgeText}
              fontSize="10"
              fontWeight="600"
              fontFamily={MONO_FONT}
            >
              {n.badge}
            </text>
          </g>
        )}

        {/* Title lines */}
        {n.title.map((label, i) => (
          <text
            key={'t-' + i}
            x={n.title.length === 1 && !n.detail.length && !n.badge ? n.width / 2 + 12 : 38}
            y={titleStartY + i * titleLineH}
            fill={ink}
            textAnchor={n.title.length === 1 && !n.detail.length && !n.badge ? 'middle' : 'start'}
            fontSize={sketch ? 17 : 14}
            fontWeight={sketch ? 600 : 700}
            fontFamily={sketch ? SKETCH_FONT : CLEAN_FONT}
          >
            {label}
          </text>
        ))}

        {/* Sub-label detail lines */}
        {n.detail.map((label, i) => (
          <text
            key={'d-' + i}
            x={n.width / 2}
            y={detailStartY + i * 16}
            fill={muted}
            textAnchor="middle"
            fontSize="10.5"
            fontWeight="500"
            fontFamily={MONO_FONT}
          >
            {label}
          </text>
        ))}
      </g>
    );
  }

  function drawing(expanded: boolean) {
    if (!graph) return <p role="status" className="text-sm text-[var(--text-muted)]">{failed ? 'Diagram unavailable. Follow the steps below.' : 'Drawing diagram…'}</p>;
    const { width, height } = graph;
    const canvasBg = dark ? '#111115' : '#FAF9F6';
    const dotColor = dark ? 'rgba(255,255,255,0.065)' : 'rgba(24,24,27,0.08)';
    return <>
      <div className="print:hidden mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="inline-flex rounded-lg border hairline bg-[var(--bg-subtle)] p-0.5 font-mono text-[11px]">
          <button
            type="button"
            onClick={() => setSketch(true)}
            aria-pressed={sketch}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
              sketch ? 'bg-indigo-500/18 text-indigo-400 dark:text-indigo-300 font-semibold' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Pencil size={12} />Sketch
          </button>
          <button
            type="button"
            onClick={() => setSketch(false)}
            aria-pressed={!sketch}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
              !sketch ? 'bg-indigo-500/18 text-indigo-400 dark:text-indigo-300 font-semibold' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Shapes size={12} />Clean
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 font-mono font-semibold text-[var(--accent)]">
          {onEditOnBoard && (
            <button
              type="button"
              onClick={() => onEditOnBoard(graph, title)}
              className="inline-flex items-center gap-1 rounded-md border border-indigo-500/30 bg-indigo-500/10 hover:bg-indigo-500/20 px-2 py-0.5 text-[11px] font-sans font-semibold text-[var(--accent)] transition cursor-pointer icon-draw-hover"
              title="Import nodes and arrows onto Whiteboard"
            >
              <PenTool size={11} />Edit on Board
            </button>
          )}
          <button type="button" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom((z) => z - 0.25)} className="disabled:opacity-40 cursor-pointer"><Minus size={15} /></button>
          <button type="button" aria-label="Fit flow" onClick={() => setZoom(1)} className="cursor-pointer">{Math.round(zoom * 100)}%</button>
          <button type="button" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom((z) => z + 0.25)} className="disabled:opacity-40 cursor-pointer"><Plus size={15} /></button>
          <button type="button" onClick={() => download(false)} className="cursor-pointer hover:underline">SVG</button>
          <button type="button" onClick={() => download(true)} className="cursor-pointer hover:underline">PNG</button>
          {!expanded && <button type="button" aria-label="Expand flow" onClick={() => dialog.current?.showModal()} className="cursor-pointer"><Maximize size={15} /></button>}
        </div>
      </div>
      {exportError && <p role="alert" className="print:hidden mb-2 text-xs text-rose-500">{exportError}</p>}
      <div className="ng-diagram-scroll overflow-auto rounded-xl border hairline" style={{ maxHeight: expanded ? '80vh' : '65vh', background: canvasBg }}>
        <div className="ng-diagram-inner mx-auto p-2" style={{ width: 'min(' + 100 * zoom + '%, ' + width * zoom + 'px)', minWidth: width * 0.72 * zoom }}>
          <svg
            ref={expanded ? undefined : svg}
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            xmlns="http://www.w3.org/2000/svg"
            className="ng-diagram-svg h-auto w-full rounded-lg"
            role="img"
            aria-label={title}
            fontFamily={sketch ? SKETCH_FONT : CLEAN_FONT}
          >
            <defs>
              <pattern id={expanded ? patternId + '-exp' : patternId} width="20" height="20" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="1" fill={dotColor} />
              </pattern>
            </defs>
            <rect width={width} height={height} fill={canvasBg} />
            <rect width={width} height={height} fill={`url(#${expanded ? patternId + '-exp' : patternId})`} />
            {graph.groups.map(renderGroup)}
            {graph.edges.map(renderEdge)}
            {graph.children.map(renderNode)}
          </svg>
        </div>
      </div>
    </>;
  }

  return <figure className="ng-diagram-card my-4 min-w-0 rounded-2xl elevated-card p-4 border-l-4 border-l-indigo-500">
    <figcaption className="mb-2 font-display font-semibold text-sm">{title}</figcaption>
    {drawing(false)}
    <dialog aria-label={title} ref={dialog} className="print:hidden m-auto w-[96vw] max-w-6xl rounded-2xl elevated-card bg-[var(--bg-card-solid)] p-5 text-inherit backdrop:bg-black/70">
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="font-display text-sm font-semibold">{title}</span>
        <button type="button" className="cursor-pointer rounded-lg p-1 hover:bg-[var(--bg-hover)]" aria-label="Close expanded flow" onClick={() => dialog.current?.close()}><X size={18} /></button>
      </div>
      {drawing(true)}
    </dialog>
    {flow.steps.length > 0 && (
      <ol className="my-3 list-decimal space-y-1.5 pl-5 text-sm leading-6 text-[var(--text-body)] marker:font-semibold marker:text-[var(--accent)]">
        {flow.steps.map((s, i) => (
          <li key={i} className="ng-print-step">
            <RichInlineText text={stripListPrefix(s)} allowHighlight={false} />
          </li>
        ))}
      </ol>
    )}
    {generate && <FlowAction generate={generate} redraw />}
  </figure>;
}
