import React, { useMemo } from 'react';
import { Clock, Eye, FileText } from 'lucide-react';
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
  const label = m[0].split(']')[0] + ']';
  return { seconds, label, rest: m[7] || '' };
}

export const SourceViewer: React.FC<SourceViewerProps> = ({
  transcript,
  sourceMeta,
  onSeekTimestamp,
}) => {
  const isMultimodal = sourceMeta?.ingestionMethod === 'gemini_video';
  const entries = useMemo(
    () =>
      (transcript || '')
        .split('\n')
        .filter((l) => l.trim().length > 0)
        .map((line) => ({ line, parsed: parseTimestampPrefix(line.trim()) })),
    [transcript]
  );

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {isMultimodal ? (
            <Eye className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          ) : (
            <FileText className="w-4 h-4 text-[var(--ng-learning)]" />
          )}
          <div>
            <div className="text-xs font-semibold text-[var(--ng-text)]">
              {isMultimodal
                ? 'AI Multimodal Lecture Evidence (Audio + Slides/Whiteboard Observations)'
                : sourceMeta?.ingestionMethod === 'groq_whisper'
                ? 'Uploaded Media Speech Transcript (Groq Whisper)'
                : 'Authorized YouTube Caption Transcript'}
            </div>
            <div className="text-[11px] text-[var(--ng-muted)]">
              {isMultimodal
                ? 'Generated from Gemini Video Understanding; visual observations and spoken summaries are explicitly tagged.'
                : 'Verbatim timestamped captions/transcript extracted from the lecture source.'}
            </div>
          </div>
        </div>
        {sourceMeta?.timelineLimited && sourceMeta.timelineNote && (
          <span className="text-[11px] px-2.5 py-1 rounded-lg bg-indigo-500/10 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300">
            {sourceMeta.timelineNote}
          </span>
        )}
      </div>

      <div className="rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-4 space-y-2 max-h-[70vh] overflow-y-auto">
        {entries.length === 0 ? (
          <p className="text-sm text-[var(--ng-muted)]">No source evidence recorded for this lecture.</p>
        ) : (
          entries.map(({ line, parsed }, idx) => {
            if (parsed) {
              return (
                <div key={idx} className="flex items-start gap-2.5 text-xs md:text-sm leading-relaxed py-1 border-b border-[var(--ng-border)]/40 last:border-b-0">
                  <button
                    type="button"
                    onClick={() => onSeekTimestamp && onSeekTimestamp(parsed.seconds)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--ng-surface-alt)] text-[var(--ng-accent)] font-mono text-[11px] shrink-0 hover:underline cursor-pointer"
                  >
                    <Clock className="w-3 h-3" />
                    {parsed.label}
                  </button>
                  <span className="text-[var(--ng-text)]">{parsed.rest}</span>
                </div>
              );
            }
            return (
              <div key={idx} className="text-xs md:text-sm text-[var(--ng-muted)] pl-4 leading-relaxed">
                {line}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
