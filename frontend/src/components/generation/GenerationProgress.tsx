import React from 'react';
import { AlertCircle, CheckCircle2, Circle, Loader2, XCircle } from 'lucide-react';
import { WebDiagrams } from '../diagrams/WebDiagrams';
import { ContentBlock } from '../notes/ContentBlock';
import { GenerationJob, ThemeMode } from '../../types';

interface GenerationProgressProps {
  job: GenerationJob;
  theme: ThemeMode;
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
  onResume,
  onCancel,
  onBackHome,
}) => {
  const activeIndex = STATUS_INDEX[job.status] ?? (job.total_chapters ? STATUS_INDEX.GENERATING_NOTES : 0);
  const isTerminal = (job.status === 'FAILED' || job.status === 'PARTIALLY_COMPLETED') || job.status === 'CANCELLED' || job.status === 'COMPLETED';
  const partialChapters = job.partial_result?.chapters || [];

  return (
    <div className="ng-enter max-w-3xl mx-auto py-6 px-4 space-y-6 text-[var(--ng-text)]">
      <div className="rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-6 space-y-5 shadow-xs">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ng-accent)]">
              {(job.status === 'FAILED' || job.status === 'PARTIALLY_COMPLETED')
                ? 'Generation Stopped'
                : job.status === 'CANCELLED'
                ? 'Generation Cancelled'
                : 'Building Your Study Workspace'}
            </div>
            <h2 className="text-xl font-serif font-bold mt-1">
              {job.metadata?.title || job.source_input}
            </h2>
            {job.metadata?.channel && (
              <p className="text-xs text-[var(--ng-muted)] mt-0.5">{job.metadata.channel}</p>
            )}
          </div>

          {!isTerminal ? (
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-1.5 rounded-xl border border-[var(--ng-border)] hover:border-red-500 text-xs text-[var(--ng-muted)] hover:text-red-500 cursor-pointer"
            >
              Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={onBackHome}
              className="px-3.5 py-1.5 rounded-xl bg-[var(--ng-button)] text-white text-xs font-semibold cursor-pointer"
            >
              Back to Home
            </button>
          )}
        </div>

        {/* Real Step Checklist */}
        <div className="space-y-2.5 pt-2">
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
                  <CheckCircle2 className="ng-pop w-4 h-4 text-[var(--ng-learning)] shrink-0" />
                ) : isActive ? (
                  <Loader2 className="w-4 h-4 text-[var(--ng-accent)] animate-spin shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-[var(--ng-border)] shrink-0" />
                )}
                <span
                  className={
                    isDone
                      ? 'text-[var(--ng-text)] font-medium'
                      : isActive
                      ? 'text-[var(--ng-accent)] font-semibold'
                      : 'text-[var(--ng-muted)]'
                  }
                >
                  {label}
                </span>
              </div>
            );
          })}
        </div>

        {job.current_step && !isTerminal && (
          <div className="text-xs text-[var(--ng-muted)] bg-[var(--ng-surface-alt)] border border-[var(--ng-border)] rounded-xl px-3.5 py-2.5">
            {job.current_step} · You can safely navigate away and return anytime.
          </div>
        )}

        {(job.status === 'FAILED' || job.status === 'PARTIALLY_COMPLETED') && (
          <div className="rounded-xl border border-red-500/35 bg-red-500/8 p-4 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">{job.status === 'PARTIALLY_COMPLETED' ? 'Progress saved' : 'Unable to complete generation'}</div>
              {job.status === 'PARTIALLY_COMPLETED' && (
                <button onClick={onResume} className="my-2 underline">Resume from last chapter</button>
              )}
              <p className="mt-1">{job.error_message || 'An unexpected error occurred.'}</p>
            </div>
          </div>
        )}

        {job.status === 'CANCELLED' && (
          <div className="rounded-xl border border-[var(--ng-border)] bg-[var(--ng-surface-alt)] p-4 flex items-center gap-2 text-xs text-[var(--ng-muted)]">
            <XCircle className="w-4 h-4 shrink-0" />
            <span>This generation job was cancelled.</span>
          </div>
        )}
      </div>

      {job.draft && !isTerminal && (
        <section className="rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-6">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ng-accent)]">
            <span className="h-2 w-2 rounded-full bg-current" />
            Live draft
          </div>
          <h2 className="mt-2 text-2xl font-serif font-semibold">{job.draft.title}</h2>
          <div className="live-cursor mt-4 whitespace-pre-wrap break-words text-base leading-7">
            {job.draft.text}
          </div>
        </section>
      )}

      {/* Finished chapters are readable while generation continues. */}
      {partialChapters.length > 0 && (
        <div className="rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-5 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--ng-learning)]">
            Completed Chapters Ready ({partialChapters.length}/{job.total_chapters || partialChapters.length})
          </div>
          <div className="space-y-2">
            {partialChapters.map((ch, idx) => (
              <details key={ch.id} className="rounded-xl border border-[var(--ng-border)] p-4">
                <summary className="cursor-pointer text-sm font-semibold">
                  Chapter {idx + 1} &middot; {ch.title}
                </summary>
                {ch.concepts.map(concept => (
                  <section key={concept.id} className="mt-5 space-y-3">
                    <h3 className="font-serif text-xl font-semibold">{concept.title}</h3>
                    {concept.summary && <p className="leading-7">{concept.summary}</p>}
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
