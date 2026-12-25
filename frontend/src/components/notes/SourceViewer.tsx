import React, { useMemo, useState } from 'react';
import { Clock, Eye, FileText, Lightbulb, Search } from 'lucide-react';
import { SourceMetadata } from '../../types';

interface SourceViewerProps {
  transcript: string;
  sourceMeta?: SourceMetadata | null;
  onSeekTimestamp?: (seconds: number) => void;
}

function parseTimestampPrefix(line: string): { seconds: number; label: string; rest: string } | null {
  const m = line.match(/^\[(?:(\d+):)?(\d+):(\d+)(?:\s*-\s*(?:(\d+):)?(\d+):(\d+))?\]\s*(.*)$/);
  if (!m) return null;
  const h = Number(m[1] || 0);
  const mins = Number(m[2] || 0);
  const secs = Number(m[3] || 0);
  const seconds = h * 3600 + mins * 60 + secs;
  const label = m[0].split(']')[0].replace('[', '');
  return { seconds, label, rest: m[7] || '' };
}

const TAG_MAP: Record<string, { label: string; cls: string; icon?: React.ReactNode }> = {
  'SPOKEN SUMMARY': {
    label: 'Spoken',
    cls: 'bg-[var(--bg-hover)] text-[var(--text-muted)]',
  },
  'VISUAL/SLIDE/WHITEBOARD': {
    label: 'Visual',
    cls: 'bg-indigo-500/12 text-[var(--accent)]',
    icon: <Eye className="w-3 h-3" />,
  },
  'INSTRUCTOR ANALOGIES': {
    label: 'Analogy',
    cls: 'bg-amber-500/12 text-[var(--amber)]',
    icon: <Lightbulb className="w-3 h-3" />,
  },
  'FORMULAS/CODE ON SCREEN': {
    label: 'Code / Formula',
    cls: 'bg-emerald-500/12 text-[var(--emerald)]',
  },
  'SOLVED EXAMPLES': {
    label: 'Example',
    cls: 'bg-cyan-500/12 text-cyan-500 dark:text-cyan-400',
  },
};

function parseTaggedLine(line: string): { tagKey: string; body: string } | null {
  const m = line.match(/^\s*\[(SPOKEN SUMMARY|VISUAL\/SLIDE\/WHITEBOARD|INSTRUCTOR ANALOGIES|FORMULAS\/CODE ON SCREEN|SOLVED EXAMPLES)\]:\s*(.*)$/i);
  if (!m) return null;
  return { tagKey: m[1].toUpperCase(), body: m[2] };
}

export const SourceViewer: React.FC<SourceViewerProps> = ({
  transcript,
  sourceMeta,
  onSeekTimestamp,
}) => {
  const [query, setQuery] = useState('');
  const isMultimodal = sourceMeta?.ingestionMethod === 'gemini_video';

  const entries = useMemo(() => {
    const raw = (transcript || '')
      .split('\n')
      .filter((l) => l.trim().length > 0)
      .map((line) => ({
        line: line.trim(),
        parsed: parseTimestampPrefix(line.trim()),
        tag: parseTaggedLine(line.trim()),
      }));
    const q = query.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((e) => e.line.toLowerCase().includes(q));
  }, [transcript, query]);

  return (
    <div className="space-y-4 animate-enter">
      <div className="elevated-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {isMultimodal ? (
            <span className="p-2 rounded-xl bg-indigo-500/12 text-[var(--accent)]">
              <Eye className="w-4 h-4" />
            </span>
          ) : (
            <span className="p-2 rounded-xl bg-emerald-500/12 text-[var(--emerald)]">
              <FileText className="w-4 h-4" />
            </span>
          )}
          <div>
            <div className="font-display text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
              {isMultimodal
                ? 'Multimodal Lecture Evidence'
                : sourceMeta?.ingestionMethod === 'groq_whisper'
                ? 'Uploaded Media Transcript (Whisper)'
                : 'YouTube Caption Transcript'}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              {isMultimodal
                ? 'Audio, slide, and whiteboard observations extracted with timestamps.'
                : 'Verbatim timestamped transcript from the lecture source.'}
            </div>
          </div>
        </div>
        {sourceMeta?.timelineLimited && sourceMeta.timelineNote && (
          <span className="font-mono text-[10px] px-2.5 py-1 rounded-full bg-amber-500/12 border border-amber-500/25 text-[var(--amber)]">
            {sourceMeta.timelineNote}
          </span>
        )}
      </div>

      <div className="elevated-card rounded-2xl p-5 space-y-4">
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search timestamped lecture transcript..."
            aria-label="Search transcript"
            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl text-xs border hairline bg-[var(--bg-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-indigo-500 transition"
          />
        </div>

        <div className="space-y-2.5 max-h-[65vh] overflow-y-auto pr-1">
          {entries.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] text-center py-6">
              {query.trim() ? 'No matching transcript lines.' : 'No source evidence recorded for this lecture.'}
            </p>
          ) : (
            entries.map(({ line, parsed, tag }, idx) => {
              if (parsed) {
                return (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border hairline flex items-start gap-3 text-xs leading-relaxed"
                  >
                    <button
                      type="button"
                      onClick={() => onSeekTimestamp && onSeekTimestamp(parsed.seconds)}
                      className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-indigo-500/15 text-[var(--accent)] hover:bg-indigo-500/25 shrink-0 inline-flex items-center gap-1 cursor-pointer transition"
                    >
                      <Clock className="w-3 h-3" />
                      {parsed.label}
                    </button>
                    <span className="text-[var(--text-primary)] font-medium">{parsed.rest}</span>
                  </div>
                );
              }
              if (tag) {
                const meta = TAG_MAP[tag.tagKey] || TAG_MAP['SPOKEN SUMMARY'];
                return (
                  <div key={idx} className="pl-3 flex items-start gap-2.5 text-xs leading-relaxed">
                    <span className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded-md shrink-0 inline-flex items-center gap-1 ${meta.cls}`}>
                      {meta.icon}
                      {meta.label}
                    </span>
                    <span className="text-[var(--text-body)]">{tag.body}</span>
                  </div>
                );
              }
              return (
                <div key={idx} className="text-xs text-[var(--text-body)] pl-3 leading-relaxed">
                  {line}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
