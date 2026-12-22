import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { inlineDiagram, type WebDiagram } from '../../utils/webDiagrams';

interface Props {
  title: string;
  saved?: WebDiagram;
  onSave?: (diagram: WebDiagram | null) => Promise<void>;
}

function isSafeDiagramUrl(value: string): boolean {
  return value.startsWith('https://') || (value.startsWith('/') && !value.startsWith('//'));
}

export function WebDiagrams({ title, saved, onSave }: Props) {
  const [dismissed, setDismissed] = useState(false);
  const [broken, setBroken] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const shown = saved || (dismissed ? undefined : inlineDiagram(title));
  if (!shown || !isSafeDiagramUrl(shown.image) || !isSafeDiagramUrl(shown.source)) return null;

  const save = async (diagram: WebDiagram | null) => {
    if (!onSave || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      await onSave(diagram);
      if (!diagram) setDismissed(true);
    } catch {
      setSaveError('Could not update your notes. Please retry.');
    } finally {
      setSaving(false);
    }
  };
  const button = 'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--ng-accent)] hover:bg-[var(--ng-surface-alt)] cursor-pointer';
  return (
    <div className="min-w-0 space-y-2">
      <figure className="overflow-hidden rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)]">
        {broken !== shown.image ? (
          <a href={shown.image} target="_blank" rel="noopener noreferrer" className="block bg-white p-2">
            <img src={shown.image} alt={shown.title} loading="lazy" referrerPolicy="no-referrer"
              className="mx-auto max-h-[490px] w-full cursor-zoom-in object-contain"
              onError={() => setBroken(shown.image)} />
          </a>
        ) : <p className="p-3 text-sm">Image unavailable.</p>}
        <figcaption className="space-y-1 p-3 text-xs leading-5 text-[var(--ng-muted)]">
          <a href={shown.source} target="_blank" rel="noopener noreferrer" className="font-semibold text-[var(--ng-accent)]">
            {shown.title} <ExternalLink size={12} className="inline" />
          </a>
          <p>{[shown.author, shown.license, shown.image.startsWith('https:') ? 'Wikimedia Commons' : 'Illustration'].filter(Boolean).join(' / ')}</p>
          {onSave && shown.image.startsWith('https:') && (
            <button type="button" disabled={saving} className={button} onClick={() => save(saved ? null : shown)}>
              {saved ? 'Remove from notes' : 'Save to notes'}
            </button>
          )}
        </figcaption>
      </figure>
      {saveError && <p role="alert" className="text-sm">{saveError}</p>}
    </div>
  );
}
