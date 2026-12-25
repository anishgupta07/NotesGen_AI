import React from 'react';
import { AlertCircle, CheckCircle2, Circle, Loader2, XCircle } from 'lucide-react';
import { WebDiagrams } from '../diagrams/WebDiagrams';
import { ContentBlock } from '../notes/ContentBlock';
import { GenerationJob, ThemeMode } from '../../types';

interface GenerationProgressProps {
  job: GenerationJob;
  theme: ThemeMode;
  resuming?: boolean;
  onResume: () => void;
  onCancel: () => void;
  onBackHome: () => void;
}

const ORDERED_STAGES: { key: string; label: string }[] = [
  { key: 'VALIDATING', label: 'Video validated' },
  { key: 'ANALYZING_VIDEO', label: 'Lecture analyzed' },
  { key: 'CHECKING_EDUCATIONAL_CONTENT', label: 'Educational content verified' },
  { key: 'IDENTIFYING_CHAPTERS', label: 'Topic chapters identified' },
  { key: 'GENERATING_NOTES', label: 'Generating structured chapter notes' },
  { key: 'VALIDATING_OUTPUT', label: 'Checking note accuracy' },
  { key: 'BUILDING_RAG_INDEX', label: 'Preparing study workspace' },
];

const STATUS_INDEX: Record<string, number> = {
  WAITING: 0,
  QUEUED: 0,
  VALIDATING: 0,
  ANALYZING_VIDEO: 1,
  CHECKING_EDUCATIONAL_CONTENT: 2,
  IDENTIFYING_CHAPTERS: 3,
  GENERATING_NOTES: 4,
  VALIDATING_OUTPUT: 5,
  BUILDING_RAG_INDEX: 6,
  COMPLETED: 7,
};

export const GenerationProgress: React.FC<GenerationProgressProps> = ({
  job,
  theme,
  resuming = false,
  onResume,
  onCancel,
  onBackHome,
}) => {
  const activeIndex = STATUS_INDEX[job.status] ?? (job.total_chapters ? STATUS_INDEX.GENERATING_NOTES : 0);
  const isTerminal =
    job.status === 'FAILED' ||
    job.status === 'PARTIALLY_COMPLETED' ||
    job.status === 'CANCELLED' ||
    job.status === 'COMPLETED';
  const partialChapters = job.partial_result?.chapters || [];
  const pct = job.status === 'COMPLETED'
    ? 100
    : Math.max(12, Math.min(96, Math.round(((activeIndex + (job.total_chapters ? (job.completed_chapters || 0) / job.total_chapters : 0.2)) / ORDERED_STAGES.length) * 100)));

  return (
    <div className="ng-enter max-w-3xl mx-auto py-8 px-5 space-y-6 text-[var(--text-primary)]">
      <div className="elevated-card rounded-2xl p-6 space-y-5 relative overflow-hidden">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-500/50 to-transparent" />
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {!isTerminal && (
              <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-[var(--accent)] shrink-0">
                <Loader2 className="w-5 h-5 animate-spin" />
              </div>
            )}
            <div className="min-w-0">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                {job.status === 'FAILED' || job.status === 'PARTIALLY_COMPLETED'
                  ? 'Generation Stopped'
                  : job.status === 'CANCELLED'
                  ? 'Generation Cancelled'
                  : job.status === 'WAITING'
                  ? 'Queued in Playlist'
                  : 'Building Your Study Workspace'}
              </div>
              <h2 className="font-display text-xl font-bold mt-0.5 truncate">
                {job.metadata?.title || job.source_input}
              </h2>
              {job.metadata?.channel && (
                <p className="text-xs text-[var(--text-muted)] mt-0.5">{job.metadata.channel}</p>
              )}
            </div>
          </div>

          {!isTerminal ? (
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-1.5 rounded-lg border hairline hover:border-rose-500/50 hover:bg-rose-500/10 text-xs text-[var(--text-body)] hover:text-rose-400 transition cursor-pointer shrink-0"
            >
              Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={onBackHome}
              className="px-3.5 py-1.5 rounded-lg ng-brand-gradient text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              Back to Home
            </button>
          )}
        </div>

        {/* Gradient progress bar */}
        <div className="h-1.5 w-full rounded-full bg-[var(--bg-hover)] overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${pct}%`,
              background: 'linear-gradient(90deg, #6366F1, #06B6D4, #10B981)',
            }}
          />
        </div>

        {/* Step Checklist */}
        <div className="space-y-2.5">
          {ORDERED_STAGES.map((stage, idx) => {
            const isDone = activeIndex > idx || job.status === 'COMPLETED';
            const isActive = activeIndex === idx && !isTerminal;
            const label =
              stage.key === 'GENERATING_NOTES' && job.total_chapters
                ? isTerminal || isDone
                  ? `${job.completed_chapters || 0} of ${job.total_chapters} chapters generated`
                  : `Generating chapter ${Math.min((job.completed_chapters || 0) + 1, job.total_chapters)} of ${job.total_chapters}...`
                : stage.key === 'IDENTIFYING_CHAPTERS' && isDone && job.total_chapters
                ? `${job.total_chapters} chapters identified`
                : stage.label;

            return (
              <div key={stage.key} className="flex items-center gap-3 text-sm">
                {isDone ? (
                  <CheckCircle2 className="animate-pop w-4 h-4 text-[var(--emerald)] shrink-0" />
                ) : isActive ? (
                  <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-[var(--border-strong)] shrink-0" />
                )}
                <span
                  className={
                    isDone
                      ? 'text-[var(--text-primary)] font-medium'
                      : isActive
                      ? 'text-[var(--accent)] font-semibold'
                      : 'text-[var(--text-muted)]'
                  }
                >
                  {label}
                </span>
              </div>
            );
          })}
        </div>

        {job.current_step && !isTerminal && (
          <div className="text-xs text-[var(--text-body)] bg-[var(--bg-subtle)] border hairline rounded-xl px-3.5 py-2.5">
            {job.current_step} · You can safely navigate away and return anytime.
          </div>
        )}

        {(job.status === 'FAILED' || job.status === 'PARTIALLY_COMPLETED') && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 flex items-start gap-2.5 text-xs text-rose-600 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">
                {job.status === 'PARTIALLY_COMPLETED' ? 'Progress saved' : 'Unable to complete generation'}
              </div>
              {job.status === 'PARTIALLY_COMPLETED' && (
                <button
                  type="button"
                  disabled={resuming}
                  onClick={onResume}
                  className="my-2 px-3 py-1 rounded-lg bg-indigo-500 text-white font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-default"
                >
                  {resuming ? 'Resuming…' : 'Resume from last chapter'}
                </button>
              )}
              <p className="mt-1">{job.error_message || 'An unexpected error occurred.'}</p>
            </div>
          </div>
        )}

        {job.status === 'CANCELLED' && (
          <div className="rounded-xl border hairline bg-[var(--bg-subtle)] p-4 flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <XCircle className="w-4 h-4 shrink-0" />
            <span>This generation job was cancelled.</span>
          </div>
        )}
      </div>

      {job.draft && !isTerminal && (
        <section className="elevated-card rounded-2xl p-6">
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)]">
            <span className="h-2 w-2 rounded-full bg-current animate-pulse" />
            Live draft
          </div>
          <h2 className="mt-2 font-display text-2xl font-bold">{job.draft.title}</h2>
          <div className="live-cursor mt-4 whitespace-pre-wrap break-words text-[15px] leading-[1.75] text-[var(--text-body)]">
            {job.draft.text}
          </div>
        </section>
      )}

      {partialChapters.length > 0 && (
        <div className="elevated-card rounded-2xl p-5 space-y-3">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--emerald)]">
            Completed Chapters Ready ({partialChapters.length}/{job.total_chapters || partialChapters.length})
          </div>
          <div className="space-y-2">
            {partialChapters.map((ch, idx) => (
              <details key={ch.id} className="rounded-xl border hairline bg-[var(--bg-subtle)] p-4">
                <summary className="cursor-pointer font-display text-sm font-semibold">
                  Chapter {idx + 1} &middot; {ch.title}
                </summary>
                {ch.concepts.map((concept) => (
                  <section key={concept.id} className="mt-5 space-y-3">
                    <h3 className="font-display text-xl font-bold">{concept.title}</h3>
                    {concept.summary && <p className="leading-[1.7] text-[var(--text-body)]">{concept.summary}</p>}
                    <WebDiagrams key={concept.title} title={concept.title} />
                    {concept.blocks.map((block, i) => (
                      <ContentBlock key={i} block={block} concept={concept} theme={theme} />
                    ))}
                  </section>
                ))}
              </details>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
