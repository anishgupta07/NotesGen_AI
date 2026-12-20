import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Images, Search, X } from 'lucide-react';
import { inlineDiagram, searchDiagrams, topicKeywords, type WebDiagram } from '../utils/webDiagrams';

interface Props {
  title: string;
  autoSearch?: boolean;
  saved?: WebDiagram;
  onSave?: (diagram: WebDiagram | null) => Promise<void>;
}

export function WebDiagrams({ title, autoSearch, saved, onSave }: Props) {
  const anchor = useRef<HTMLDivElement>(null);
  const [suggested, setSuggested] = useState(() => inlineDiagram(title));
  const [broken, setBroken] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const shown = saved || suggested;
  const save = async (diagram: WebDiagram | null) => {
    if (!onSave || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      await onSave(diagram);
      if (!diagram) setSuggested(undefined);
      setState('closed');
    } catch {
      setSaveError('Could not update your notes. Please retry.');
    } finally {
      setSaving(false);
    }
  };
  const [query, setQuery] = useState(() => topicKeywords(title));
  const [state, setState] = useState<'closed' | 'loading' | 'ready' | 'error'>('closed');
  const [results, setResults] = useState<WebDiagram[]>([]);
  const [index, setIndex] = useState(0);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (!autoSearch || shown || !anchor.current || !window.IntersectionObserver || state !== 'closed') return;
    const keywords = topicKeywords(title);
    if (!keywords) return;
    const controller = new AbortController();
    let delay: number;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      delay = window.setTimeout(async () => {
        try {
          const images = await searchDiagrams(keywords, controller.signal);
          if (!controller.signal.aborted && images.length) setSuggested(images[0]);
        } catch {
          // Manual search remains available when a suggestion cannot load.
        }
      }, 350);
    });
    observer.observe(anchor.current);
    return () => {
      observer.disconnect();
      window.clearTimeout(delay);
      controller.abort();
    };
  }, [title, autoSearch, shown, state]);

  const search = async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const timeout = window.setTimeout(() => controller.abort('timeout'), 10000);
    setState('loading');
    setIndex(0);
    setResults([]);
    try {
      const found = await searchDiagrams(query.trim(), controller.signal);
      if (request.current === controller && (!controller.signal.aborted || controller.signal.reason === 'timeout')) {
        setResults(found);
        setState('ready');
      }
    } catch {
      if (!controller.signal.aborted || controller.signal.reason === 'timeout') setState('error');
    } finally {
      clearTimeout(timeout);
    }
  };

  const button = 'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--ng-accent)] hover:bg-[var(--ng-surface-alt)] cursor-pointer';
  if (state === 'closed') return (
    <div ref={anchor} className="min-w-0 space-y-2">
      {shown && <figure className="overflow-hidden rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)]">
        {broken !== shown.image ? (
          <a href={shown.image} target="_blank" rel="noopener noreferrer" className="block bg-white p-2">
            <img src={shown.image} alt={shown.title} loading="lazy" referrerPolicy="no-referrer"
              className="mx-auto max-h-[490px] w-full cursor-zoom-in object-contain"
              onError={() => setBroken(shown.image)} />
          </a>
        ) : <p className="p-3 text-sm">Image unavailable. Try another diagram.</p>}
        <figcaption className="space-y-1 p-3 text-xs leading-5 text-[var(--ng-muted)]">
          <a href={shown.source} target="_blank" rel="noopener noreferrer" className="font-semibold text-[var(--ng-accent)]">
            {shown.title} <ExternalLink size={12} className="inline" />
          </a>
          <p>{[shown.author, shown.license, shown.image.startsWith('https:') ? 'Wikimedia Commons' : 'Illustration'].filter(Boolean).join(' · ')}</p>
          {onSave && shown.image.startsWith('https:') && (
            <button type="button" disabled={saving} className={button} onClick={() => save(saved ? null : shown)}>
              {saved ? 'Remove from notes' : 'Save to notes'}
            </button>
          )}
        </figcaption>
      </figure>}
      {saveError && <p role="alert" className="text-sm">{saveError}</p>}
      <button type="button" className={button + ' border border-[var(--ng-border)]'}
        title={'Search Wikimedia Commons for ' + query} onClick={search}>
        <Images size={15} /> {shown ? 'Find another diagram' : 'Find diagrams'}
      </button>
    </div>
  );

  const active = results[index];
  return (
    <section aria-label="Web diagrams" className="my-3 min-w-0 space-y-3 rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-4">
      <header className="flex items-center justify-between">
        <h4 className="flex items-center gap-2 text-sm font-semibold"><Images size={16} /> Web diagrams</h4>
        <button type="button" className={button} aria-label="Close diagrams" onClick={() => {
          request.current?.abort();
          request.current = null;
          setState('closed');
        }}><X size={16} /></button>
      </header>
      <form className="flex gap-2" onSubmit={event => { event.preventDefault(); void search(); }}>
        <input aria-label="Diagram keywords" className="min-w-0 flex-1 rounded-lg border border-[var(--ng-border)] bg-[var(--ng-bg)] px-3 py-2 text-sm"
          value={query} maxLength={90} onChange={event => setQuery(event.target.value)} />
        <button type="submit" disabled={!query.trim() || state === 'loading'} aria-label="Search Wikimedia Commons"
          className="rounded-lg bg-[var(--ng-button)] px-3 text-white disabled:opacity-50"><Search size={16} /></button>
      </form>
      <div role="status" className="text-sm text-[var(--ng-muted)]">
        {state === 'loading' && 'Searching Wikimedia Commons...'}
        {state === 'error' && 'Wikimedia Commons is unavailable. Retry or open image search below.'}
        {state === 'ready' && !active && 'No matching diagrams found. Try fewer words or a different topic.'}
      </div>
      {active && <figure className="space-y-2">
        <a href={active.image} target="_blank" rel="noopener noreferrer" title="Open larger image"
          className="block rounded-xl bg-white p-3">
          <img key={active.image} src={active.image} alt={active.title} referrerPolicy="no-referrer"
            className="mx-auto max-h-[440px] w-full cursor-zoom-in object-contain"
            onError={() => {
              setResults(items => items.filter(item => item.image !== active.image));
              setIndex(0);
            }} />
        </a>
        <figcaption className="text-xs leading-5 break-words">
          <div className="flex items-center justify-between gap-2">
            <a href={active.source} target="_blank" rel="noopener noreferrer" className="font-medium text-[var(--ng-accent)] underline">
              {active.title} <ExternalLink className="inline" size={12} />
            </a>
            {results.length > 1 && <div className="flex shrink-0 items-center">
              <button className={button} type="button" aria-label="Previous diagram"
                onClick={() => setIndex((index + results.length - 1) % results.length)}><ChevronLeft size={16} /></button>
              {index + 1} / {results.length}
              <button className={button} type="button" aria-label="Next diagram"
                onClick={() => setIndex((index + 1) % results.length)}><ChevronRight size={16} /></button>
            </div>}
          </div>
          <p className="text-[var(--ng-muted)]">{[active.author, active.license, 'Wikimedia Commons'].filter(Boolean).join(' · ')}</p>
        </figcaption>
      </figure>}
      {saveError && <p role="alert" className="text-sm">{saveError}</p>}
      {active && onSave && (
        <button className="rounded-lg bg-[var(--ng-button)] px-3 py-2 text-sm text-white"
          type="button" disabled={saving} onClick={() => save(active)}>
          {saving ? 'Saving...' : saved ? 'Replace saved diagram' : 'Save to notes'}
        </button>
      )}
      {query.trim() && <a target="_blank" rel="noopener noreferrer" className={button}
        href={'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(query.trim() + ' diagram')}>
        Search Google Images <ExternalLink size={13} />
      </a>}
    </section>
  );
}
