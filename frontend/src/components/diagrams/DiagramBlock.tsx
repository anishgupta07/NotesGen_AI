import React, { useEffect, useId, useState } from 'react';
import DOMPurify from 'dompurify';
import { ArrowDown, Minus, Plus } from 'lucide-react';
import type { ThemeMode } from '../../types';
import { cleanDiagram, diagramLabel, type Outline } from '../../utils/diagram';

export function VisualOutline({ outline }: { outline: Outline }) {
  const steps = outline.kind === 'steps';
  return (
    <figure className="my-4 rounded-2xl border hairline bg-[var(--bg-subtle)] p-4">
      <figcaption className="mb-3 text-center font-mono text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)]">
        {steps ? 'Step by step' : 'Concept map'} · From your notes
      </figcaption>
      <div className="mx-auto w-fit rounded-xl bg-indigo-500 px-4 py-2 text-center font-display text-sm font-semibold text-white">
        {outline.title}
      </div>
      <ol className={steps ? 'mx-auto max-w-lg' : 'ml-3 border-l-2 border-indigo-500/45 pt-1'}>
        {outline.nodes.map(({ label, detail }, i) => (
          <li key={i} className="relative">
            {steps ? <ArrowDown aria-hidden className="mx-auto my-1 h-5 text-[var(--accent)]" /> :
              <span aria-hidden className="absolute top-5 w-5 border-t-2 border-indigo-500/45" />}
            <div className={'rounded-xl border hairline bg-[var(--bg-card)] p-3 text-sm leading-6 ' +
              (steps ? 'flex items-start gap-3' : 'ml-5 mt-3')}>
              <span className={'font-display font-semibold text-[var(--accent)] ' + (steps
                ? 'w-6 shrink-0 rounded-full bg-indigo-500/12 text-center font-mono text-xs' : 'block first-letter:uppercase')}>
                {label}
              </span>
              {detail && <p className="min-w-0 whitespace-pre-line break-words text-[var(--text-body)]">{detail}</p>}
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
}

// Mermaid configuration is global. Serialize theme changes with rendering.
let queue = Promise.resolve();

export const DiagramBlock: React.FC<DiagramBlockProps> = ({ code, title, theme = 'light', fallback }) => {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const source = cleanDiagram(code);
  const [image, setImage] = useState<{ url: string; width: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let cancelled = false;
    setImage(null);
    setFailed(false);
    setZoom(1);
    if (!source) return;
    queue = queue.then(async () => {
      if (cancelled) return;
      const { default: mermaid } = await import('mermaid');
      mermaid.initialize({
        startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true,
        maxEdges: 60, maxTextSize: 6000,
        flowchart: { curve: 'linear', nodeSpacing: 36, rankSpacing: 52, htmlLabels: false },
        sequence: { wrap: true, actorMargin: 36 },
        htmlLabels: false, theme: 'base',
        themeVariables: theme === 'dark' ? {
          darkMode: true, background: '#111115', primaryColor: '#1E1B4B',
          primaryTextColor: '#F4F4F5', primaryBorderColor: '#6366F1',
          secondaryColor: '#064E3B', tertiaryColor: '#18181E',
          lineColor: '#71717A', textColor: '#F4F4F5', edgeLabelBackground: '#18181E',
          clusterBkg: '#18181E', clusterBorder: '#272732',
          actorBkg: '#18181E', actorTextColor: '#F4F4F5', actorBorder: '#6366F1',
          actorLineColor: '#52525B', signalColor: '#A1A1AA', signalTextColor: '#F4F4F5',
          labelBoxBkgColor: '#1E1B4B', labelTextColor: '#F4F4F5', loopTextColor: '#F4F4F5',
        } : {
          background: '#FFFFFF', primaryColor: '#EEF2FF', primaryTextColor: '#18181B',
          primaryBorderColor: '#4F46E5', secondaryColor: '#ECFDF5', tertiaryColor: '#F3F1EC',
          lineColor: '#71717A', edgeLabelBackground: '#F3F1EC', textColor: '#18181B',
          actorBkg: '#EEF2FF', actorTextColor: '#18181B', actorBorder: '#4F46E5',
        },
      });
      const { svg } = await mermaid.render('ng-diagram-' + id, source);
      if (cancelled) return;
      const fragment = DOMPurify.sanitize(svg, {
        USE_PROFILES: { svg: true, svgFilters: true }, RETURN_DOM_FRAGMENT: true,
        FORBID_TAGS: ['foreignObject', 'image', 'script'],
      });
      const root = fragment.querySelector('svg');
      if (!root || !root.querySelector('path, rect, circle, polygon, line')) throw new Error('Empty diagram');
      const width = root.viewBox.baseVal.width || 600;
      if (!root.querySelector('text, tspan')) throw new Error('Missing diagram labels');
      // Style by geometry locally, without allowing model-supplied CSS directives.
      if (/^(flowchart|graph)\b/.test(source)) {
        root.querySelectorAll<SVGElement>('.node polygon, .node path.label-container').forEach(shape => {
          shape.style.stroke = shape.tagName === 'polygon' ? '#F59E0B' : '#10B981';
          shape.style.strokeWidth = '1.8px';
        });
      }
      root.removeAttribute('width');
      root.removeAttribute('height');
      root.style.maxWidth = 'none';
      const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(root));
      setImage({ url, width });
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [id, source, theme]);

  if (!source || failed) {
    if (fallback?.nodes.length) return <VisualOutline outline={fallback} />;
    return (
      <details className="my-3 rounded-xl border border-[var(--ng-border)] p-3 text-sm">
        <summary>{title || 'Diagram'} · {source ? 'Preview unavailable. View source' : 'No diagram data saved'}</summary>
        <pre className="overflow-x-auto whitespace-pre-wrap">{code}</pre>
      </details>
    );
  }

  return (
    <figure className="my-4 min-w-0 rounded-2xl elevated-card p-4 border-l-4 border-l-indigo-500">
      <figcaption className="mb-3 flex items-center justify-between gap-3 text-sm font-semibold">
        <span className="min-w-0 break-words font-display">
          <span className="block font-mono text-[10px] uppercase tracking-wider text-[var(--accent)]">{diagramLabel(source)}</span>
          {title}
        </span>
        {image && <div className="flex shrink-0 items-center gap-2 font-mono text-xs text-[var(--accent)]">
          <button type="button" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom((z) => z - 0.25)} className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"><Minus size={14} /></button>
          <button type="button" aria-label="Reset zoom" onClick={() => setZoom(1)} className="cursor-pointer">{Math.round(zoom * 100)}%</button>
          <button type="button" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom((z) => z + 0.25)} className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"><Plus size={14} /></button>
        </div>}
      </figcaption>
      {image ? (
        <div className="overflow-x-auto rounded-xl bg-[var(--bg-subtle)] border hairline p-3">
          <img src={image.url} alt={title || 'Lecture diagram'} onError={() => setFailed(true)}
            style={{ width: `min(${image.width * zoom}px, ${zoom * 100}%)`, maxWidth: 'none' }} className="mx-auto h-auto" />
        </div>
      ) : <p role="status" className="text-sm text-[var(--text-muted)]">Drawing diagram…</p>}
    </figure>
  );
};
