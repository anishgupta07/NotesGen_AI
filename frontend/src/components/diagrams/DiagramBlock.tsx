import React, { useEffect, useId, useState } from 'react';
import DOMPurify from 'dompurify';
import { ArrowDown, Minus, Pencil, Plus, Shapes } from 'lucide-react';
import type { ThemeMode } from '../../types';
import { cleanDiagram, diagramLabel, type Outline } from '../../utils/diagram';
import { getMermaidClassDefs } from '../../utils/flowTheme';
import { stripListPrefix } from '../../utils/noteQuality';
import { RichInlineText } from '../notes/RichInlineText';

export function VisualOutline({ outline }: { outline: Outline }) {
  const steps = outline.kind === 'steps';
  return (
    <figure className="my-4 rounded-2xl border hairline bg-[var(--bg-subtle)] p-4">
      <figcaption className="mb-3 text-center font-mono text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)]">
        {steps ? 'Step by step' : 'Concept map'} · From your notes
      </figcaption>
      <div className="mx-auto w-fit rounded-xl bg-indigo-500 px-4 py-2 text-center font-display text-sm font-semibold text-white">
        <RichInlineText text={outline.title} allowHighlight={false} />
      </div>
      <ol className={steps ? 'mx-auto max-w-lg' : 'ml-3 border-l-2 border-indigo-500/45 pt-1'}>
        {outline.nodes.map(({ label, detail }, i) => (
          <li key={i} className="relative ng-print-step">
            {steps ? <ArrowDown aria-hidden className="mx-auto my-1 h-5 text-[var(--accent)]" /> :
              <span aria-hidden className="absolute top-5 w-5 border-t-2 border-indigo-500/45" />}
            <div className={'rounded-xl border hairline bg-[var(--bg-card)] p-3 text-sm leading-6 ' +
              (steps ? 'flex items-start gap-3' : 'ml-5 mt-3')}>
              <span className={'font-display font-semibold text-[var(--accent)] ' + (steps
                ? 'w-6 shrink-0 rounded-full bg-indigo-500/12 text-center font-mono text-xs' : 'block first-letter:uppercase')}>
                {steps ? label : <RichInlineText text={stripListPrefix(label)} allowHighlight={false} />}
              </span>
              {detail && (
                <p className="min-w-0 whitespace-pre-line break-words text-[var(--text-body)]">
                  <RichInlineText text={steps ? stripListPrefix(detail) : detail} allowHighlight={false} />
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </figure>
  );
}

interface DiagramBlockProps {
  code: string;
  title?: string | null;
  theme?: ThemeMode;
  fallback?: Outline;
  suppressFallback?: boolean;
  onFallback?: () => void;
}

// Mermaid configuration is global. Serialize theme/look changes with rendering.
let queue = Promise.resolve();

function enrichFlowchartClasses(source: string, theme: ThemeMode): string {
  if (!/^(flowchart|graph)\b/i.test(source.trim())) return source;
  if (/^\s*classDef\s+/im.test(source)) return source;
  return `${source}\n${getMermaidClassDefs(theme).join('\n')}`;
}

export const DiagramBlock: React.FC<DiagramBlockProps> = ({
  code,
  title,
  theme = 'light',
  fallback,
  suppressFallback = false,
  onFallback,
}) => {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const source = cleanDiagram(code);
  const [image, setImage] = useState<{ url: string; width: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [sketch, setSketch] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setImage(null);
    setFailed(false);
    setZoom(1);
    if (!source) return;
    const renderSource = enrichFlowchartClasses(source, theme);
    queue = queue.then(async () => {
      if (cancelled) return;
      const { default: mermaid } = await import('mermaid');
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        suppressErrorRendering: true,
        maxEdges: 60,
        maxTextSize: 6000,
        look: sketch ? 'handDrawn' : 'classic',
        handDrawnSeed: 42,
        flowchart: { curve: 'basis', nodeSpacing: 40, rankSpacing: 56, htmlLabels: false },
        sequence: { wrap: true, actorMargin: 38 },
        htmlLabels: false,
        theme: 'base',
        themeVariables: theme === 'dark' ? {
          darkMode: true,
          background: '#111115',
          fontFamily: sketch ? "'Patrick Hand', 'Inter', sans-serif" : "'Inter', sans-serif",
          fontSize: sketch ? '16px' : '14px',
          primaryColor: '#17172D',
          primaryTextColor: '#F4F4F5',
          primaryBorderColor: '#818CF8',
          secondaryColor: '#0B211A',
          secondaryTextColor: '#F4F4F5',
          secondaryBorderColor: '#34D399',
          tertiaryColor: '#18181E',
          tertiaryTextColor: '#E4E4E7',
          tertiaryBorderColor: '#2DD4BF',
          lineColor: '#A1A1AA',
          textColor: '#F4F4F5',
          edgeLabelBackground: '#18181E',
          clusterBkg: '#141419',
          clusterBorder: '#3F3F46',
          actorBkg: '#0D1E2B',
          actorTextColor: '#F4F4F5',
          actorBorder: '#38BDF8',
          actorLineColor: '#52525B',
          signalColor: '#A1A1AA',
          signalTextColor: '#F4F4F5',
          labelBoxBkgColor: '#17172D',
          labelTextColor: '#F4F4F5',
          loopTextColor: '#F4F4F5',
          noteBkgColor: '#26220A',
          noteBorderColor: '#FDE047',
          noteTextColor: '#FEF9C3',
        } : {
          background: '#FAF9F6',
          fontFamily: sketch ? "'Patrick Hand', 'Inter', sans-serif" : "'Inter', sans-serif",
          fontSize: sketch ? '16px' : '14px',
          primaryColor: '#EEF2FF',
          primaryTextColor: '#18181B',
          primaryBorderColor: '#4F46E5',
          secondaryColor: '#ECFDF5',
          secondaryTextColor: '#18181B',
          secondaryBorderColor: '#059669',
          tertiaryColor: '#F0F9FF',
          tertiaryTextColor: '#18181B',
          tertiaryBorderColor: '#0284C7',
          lineColor: '#52525B',
          edgeLabelBackground: '#FFFFFF',
          clusterBkg: '#F3F1EC',
          clusterBorder: '#D4D0C5',
          textColor: '#18181B',
          actorBkg: '#F0F9FF',
          actorTextColor: '#18181B',
          actorBorder: '#0284C7',
          noteBkgColor: '#FEFCE8',
          noteBorderColor: '#CA8A04',
          noteTextColor: '#713F12',
        },
      });
      const renderId = `ng-diagram-${id}-${sketch ? 's' : 'c'}`;
      const { svg } = await mermaid.render(renderId, renderSource);
      if (cancelled) return;
      const fragment = DOMPurify.sanitize(svg, {
        USE_PROFILES: { svg: true, svgFilters: true }, RETURN_DOM_FRAGMENT: true,
        FORBID_TAGS: ['foreignObject', 'image', 'script'],
      });
      const root = fragment.querySelector('svg');
      if (!root || !root.querySelector('path, rect, circle, polygon, line')) throw new Error('Empty diagram');
      const width = root.viewBox.baseVal.width || 600;
      if (!root.querySelector('text, tspan')) throw new Error('Missing diagram labels');
      root.removeAttribute('width');
      root.removeAttribute('height');
      root.style.maxWidth = 'none';
      const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(root));
      setImage({ url, width });
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [id, source, theme, sketch]);

  useEffect(() => {
    if (!source || failed) onFallback?.();
  }, [source, failed, onFallback]);

  if (!source || failed) {
    if (suppressFallback) return null;
    if (fallback?.nodes.length) return <VisualOutline outline={fallback} />;
    if (!source) return null;
    return (
      <details className="my-3 rounded-xl border border-[var(--ng-border)] p-3 text-sm print:hidden">
        <summary>{title || 'Diagram'} · Preview unavailable. View source</summary>
        <pre className="overflow-x-auto whitespace-pre-wrap">{code}</pre>
      </details>
    );
  }

  return (
    <figure className="ng-diagram-card my-4 min-w-0 rounded-2xl elevated-card p-4 border-l-4 border-l-indigo-500">
      <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm font-semibold">
        <span className="min-w-0 break-words font-display">
          <span className="block font-mono text-[10px] uppercase tracking-wider text-[var(--accent)]">{diagramLabel(source)}</span>
          {title}
        </span>
        {image && (
          <div className="print:hidden flex shrink-0 flex-wrap items-center gap-2 font-mono text-xs text-[var(--accent)]">
            <div className="inline-flex rounded-lg border hairline bg-[var(--bg-subtle)] p-0.5 text-[11px] font-normal">
              <button
                type="button"
                onClick={() => setSketch(true)}
                aria-pressed={sketch}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 cursor-pointer ${
                  sketch ? 'bg-indigo-500/18 text-indigo-400 dark:text-indigo-300 font-semibold' : 'text-[var(--text-muted)]'
                }`}
              >
                <Pencil size={11} />Sketch
              </button>
              <button
                type="button"
                onClick={() => setSketch(false)}
                aria-pressed={!sketch}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 cursor-pointer ${
                  !sketch ? 'bg-indigo-500/18 text-indigo-400 dark:text-indigo-300 font-semibold' : 'text-[var(--text-muted)]'
                }`}
              >
                <Shapes size={11} />Clean
              </button>
            </div>
            <button type="button" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom((z) => z - 0.25)} className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"><Minus size={14} /></button>
            <button type="button" aria-label="Reset zoom" onClick={() => setZoom(1)} className="cursor-pointer">{Math.round(zoom * 100)}%</button>
            <button type="button" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom((z) => z + 0.25)} className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"><Plus size={14} /></button>
          </div>
        )}
      </figcaption>
      {image ? (
        <div className="ng-diagram-scroll dot-grid overflow-x-auto rounded-xl bg-[var(--bg-subtle)] border hairline p-4">
          <img
            src={image.url}
            alt={title || 'Lecture diagram'}
            onError={() => setFailed(true)}
            style={{ width: `min(${image.width * zoom}px, ${zoom * 100}%)`, maxWidth: 'none' }}
            className="ng-diagram-svg mx-auto h-auto"
          />
        </div>
      ) : <p role="status" className="text-sm text-[var(--text-muted)]">Drawing diagram…</p>}
    </figure>
  );
};
