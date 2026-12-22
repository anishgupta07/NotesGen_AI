import { useEffect, useRef, useState } from 'react';
import { Maximize, Minus, Plus, RefreshCw, Workflow, X } from 'lucide-react';
import type { ContentBlock, ThemeMode } from '../../types';
import { layoutFlow } from '../../utils/flow';

export function FlowAction({ generate, redraw = false }: { generate: () => Promise<void>; redraw?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const Icon = redraw ? RefreshCw : Workflow;
  return <div className="flex flex-wrap items-center gap-2 text-xs">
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

export function FlowDiagram({ flow, title, theme, generate }: {
  flow: NonNullable<ContentBlock['flow']>; title: string; theme: ThemeMode; generate?: () => Promise<void>;
}) {
  const [graph, setGraph] = useState<Awaited<ReturnType<typeof layoutFlow>>>();
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const dialog = useRef<HTMLDialogElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const dark = theme === 'dark';
  useEffect(() => {
    let active = true;
    setGraph(undefined);
    setFailed(false);
    setZoom(1);
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = 'bold 16px Arial';
    layoutFlow(flow.nodes, text => ctx.measureText(text).width)
      .then(result => { if (active) setGraph(result); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [flow]);

  function download(png: boolean) {
    if (!svg.current || !graph) return;
    const link = document.createElement('a');
    link.download = png ? 'flow.png' : 'flow.svg';
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg.current));
    if (!png) { link.href = url; link.click(); return; }
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = graph.width! * 2;
      canvas.height = graph.height! * 2;
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
      link.href = canvas.toDataURL('image/png');
      link.click();
    };
    image.src = url;
  }

  function drawing(expanded: boolean) {
    if (!graph) return <p role="status">{failed ? 'Diagram unavailable. Follow the steps below.' : 'Drawing diagram…'}</p>;
    const { width, height } = graph;
    const colors = dark ? ['#222326', '#142927', '#1b2638'] : ['#f1f5f9', '#e6faf6', '#eaf2ff'];
    const ink = dark ? '#f8fafc' : '#152239';
    const line = dark ? '#969ea9' : '#778599';
    return <>
      <div className="mb-2 flex flex-wrap items-center justify-end gap-3 text-xs font-semibold text-[var(--ng-accent)]">
        <button aria-label="Zoom out" disabled={zoom <= .5} onClick={() => setZoom((z) => z - .25)}><Minus size={16}/></button>
        <button aria-label="Fit flow" onClick={() => setZoom(1)}>{zoom * 100}%</button>
        <button aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom((z) => z + .25)}><Plus size={16}/></button>
        <button onClick={() => download(false)}>SVG</button>
        <button onClick={() => download(true)}>PNG</button>
        {!expanded && <button aria-label="Expand flow" onClick={() => dialog.current?.showModal()}><Maximize size={16}/></button>}
      </div>
      <div className="overflow-auto rounded-xl" style={{ maxHeight: expanded ? '80vh' : '65vh' }}>
        <div className="mx-auto" style={{ width: 'min(' + 100 * zoom + '%, ' + width! * zoom + 'px)', minWidth: width! * .75 * zoom }}>
          <svg ref={expanded ? undefined : svg} width={width} height={height} viewBox={'0 0 ' + width + ' ' + height}
            className="h-auto w-full" role="img" aria-label={title} fontFamily="Arial, sans-serif">
            <rect width={width} height={height} fill={dark ? '#18191b' : '#fafcff'} />
            {graph.edges?.map(e => e.sections?.map(s => {
              const points = [s.startPoint, ...(s.bendPoints || []), s.endPoint];
              const { x, y } = s.endPoint;
              return <g key={s.id}>
                <polyline points={points.map(p => p.x + ',' + p.y).join(' ')} stroke={line} strokeWidth="2" fill="none"/>
                <path d={'M' + x + ' ' + y + 'l-5 -8h10Z'} fill={line}/>
              </g>;
            }))}
            {graph.children?.map(n => <g key={n.id} transform={'translate(' + n.x + ' ' + n.y + ')'}>
              <rect width={n.width} height={n.height} rx="12" fill={colors[n.tone]} stroke={['#64748b','#0d9488','#3982ed'][n.tone]} strokeWidth="2"/>
              {[...n.title, ...n.detail].map((label, i) => <text key={i} x={n.width / 2} y={34 + i * 20}
                fill={ink} textAnchor="middle" fontSize={i < n.title.length ? 16 : 14}
                fontWeight={i < n.title.length ? 700 : 400}>{label}</text>)}
            </g>)}
          </svg>
        </div>
      </div>
    </>;
  }

  return <figure className="my-4 min-w-0 rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-4">
    <figcaption className="mb-2 font-semibold">{title}</figcaption>
    {drawing(false)}
    <dialog aria-label={title} ref={dialog} className="m-auto w-[96vw] rounded-2xl bg-[var(--ng-surface)] p-5 text-inherit backdrop:bg-black/70">
      <button className="float-left" aria-label="Close expanded flow" onClick={() => dialog.current?.close()}><X size={18}/></button>
      {drawing(true)}
    </dialog>
    <ol className="my-3 list-decimal space-y-1 pl-5 text-sm leading-6 marker:font-semibold marker:text-[var(--ng-accent)]">
      {flow.steps.map((s, i) => <li key={i}>{s}</li>)}
    </ol>
    {generate && <FlowAction generate={generate} redraw />}
  </figure>;
}
