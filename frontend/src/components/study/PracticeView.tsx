import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Flag, HelpCircle } from 'lucide-react';
import { PracticeAttempt, PracticeQuestion } from '../../types';
import { formatSeconds } from '../../utils/formatTime';

interface PracticeViewProps {
  questions: PracticeQuestion[];
  attempts: PracticeAttempt[];
  onSubmitAttempt: (payload: {
    question_id: string;
    concept_id?: string;
    selected_answer?: string;
    is_correct: boolean;
    needs_revision: boolean;
  }) => Promise<void>;
  onSeekTimestamp?: (seconds: number) => void;
}

export const PracticeView: React.FC<PracticeViewProps> = ({
  questions,
  attempts,
  onSubmitAttempt,
  onSeekTimestamp,
}) => {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [needsRev, setNeedsRev] = useState<Record<string, boolean>>({});

  const latestAttemptByQ = useMemo(() => {
    const map: Record<string, PracticeAttempt> = {};
    for (const a of attempts) {
      if (!map[a.question_id]) {
        map[a.question_id] = a;
      }
    }
    return map;
  }, [attempts]);

  const stats = useMemo(() => {
    const attemptedCount = Object.keys(latestAttemptByQ).length;
    const correctCount = Object.values(latestAttemptByQ).filter((a) => a.is_correct).length;
    const revisionCount = Object.values(latestAttemptByQ).filter((a) => a.needs_revision).length;
    return { attemptedCount, correctCount, revisionCount };
  }, [latestAttemptByQ]);

  const handleCheckAnswer = async (q: PracticeQuestion, overrideCorrect?: boolean) => {
    const userAns = (answers[q.id] || '').trim();
    const isMcqOrTf = q.type === 'mcq' || q.type === 'true_false';
    const isCorrect =
      typeof overrideCorrect === 'boolean'
        ? overrideCorrect
        : isMcqOrTf
        ? userAns.toLowerCase() === q.correctAnswer.trim().toLowerCase()
        : userAns.length > 0;

    await onSubmitAttempt({
      question_id: q.id,
      concept_id: q.conceptId || undefined,
      selected_answer: userAns || undefined,
      is_correct: isCorrect,
      needs_revision: needsRev[q.id] ?? !isCorrect,
    });
    setRevealed((prev) => ({ ...prev, [q.id]: true }));
  };

  if (questions.length === 0) {
    return (
      <div className="rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-8 text-center text-sm text-[var(--ng-muted)]">
        No practice questions were attached to this lecture. Try asking the Doubt Tutor in the right panel to test yourself!
      </div>
    );
  }

  return (
    <div className="ng-enter space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-serif font-bold text-[var(--ng-text)]">Active Recall & Practice</h2>
          <p className="text-xs text-[var(--ng-muted)]">
            Attempt each question before revealing the explanation. Weak areas are flagged for revision.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs bg-[var(--ng-surface)] border border-[var(--ng-border)] px-3.5 py-2 rounded-xl">
          <span>
            Attempted: <strong>{stats.attemptedCount}/{questions.length}</strong>
          </span>
          <span className="text-[var(--ng-learning)]">
            Correct: <strong>{stats.correctCount}</strong>
          </span>
          {stats.revisionCount > 0 && (
            <span className="text-indigo-600">
              Needs Revision: <strong>{stats.revisionCount}</strong>
            </span>
          )}
        </div>
      </div>

      <div className="space-y-4">
        {questions.map((q, idx) => {
          const past = latestAttemptByQ[q.id];
          const isRevealed = revealed[q.id] || !!past;
          const selected = answers[q.id] ?? past?.selected_answer ?? '';
          const options =
            q.type === 'true_false' && (!q.options || q.options.length === 0)
              ? ['True', 'False']
              : q.options || [];

          return (
            <div
              key={q.id}
              className="rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">
                    <HelpCircle className="w-3.5 h-3.5" />
                    Q{idx + 1} · {q.type.replace('_', ' ')}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--ng-surface-alt)] text-[var(--ng-muted)] capitalize">
                    {q.difficulty}
                  </span>
                  {q.conceptTitle && (
                    <span className="text-[var(--ng-muted)]">· {q.conceptTitle}</span>
                  )}
                </div>

                {typeof q.timestamp === 'number' && onSeekTimestamp && (
                  <button
                    type="button"
                    onClick={() => onSeekTimestamp(q.timestamp!)}
                    className="inline-flex items-center gap-1 font-mono text-[var(--ng-accent)] hover:underline cursor-pointer"
                  >
                    <Clock className="w-3 h-3" />
                    {formatSeconds(q.timestamp)}
                  </button>
                )}
              </div>

              <p className="text-sm md:text-[15px] font-medium text-[var(--ng-text)] leading-relaxed">
                {q.question}
              </p>

              {options.length > 0 ? (
                <div className="space-y-2">
                  {options.map((opt) => {
                    const isSelected = selected === opt;
                    const isRightOpt = opt.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
                    let cls = 'border-[var(--ng-border)] bg-[var(--ng-bg)] hover:border-[var(--ng-accent)]/50';
                    if (isRevealed) {
                      if (isRightOpt) cls = 'border-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300';
                      else if (isSelected) cls = 'border-red-500 bg-red-500/10 text-red-700 dark:text-red-300';
                    } else if (isSelected) {
                      cls = 'border-[var(--ng-accent)] bg-[var(--ng-accent)]/10';
                    }

                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                        className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs md:text-sm transition cursor-pointer ${cls}`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <textarea
                  rows={3}
                  value={selected}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  placeholder="Write your attempt in your own words before checking the answer..."
                  className="w-full rounded-xl border border-[var(--ng-border)] bg-[var(--ng-bg)] p-3 text-xs md:text-sm outline-none focus:border-[var(--ng-accent)]"
                />
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCheckAnswer(q)}
                    disabled={!selected.trim()}
                    className="px-4 py-1.5 rounded-xl bg-[var(--ng-button)] hover:bg-[var(--ng-accent-hover)] disabled:opacity-40 text-white text-xs font-semibold transition cursor-pointer"
                  >
                    {isRevealed ? 'Save Attempt' : 'Check & Reveal'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const nextVal = !(needsRev[q.id] ?? past?.needs_revision ?? false);
                      setNeedsRev((prev) => ({ ...prev, [q.id]: nextVal }));
                      if (isRevealed) {
                        onSubmitAttempt({
                          question_id: q.id,
                          concept_id: q.conceptId || undefined,
                          selected_answer: selected || undefined,
                          is_correct: past?.is_correct ?? false,
                          needs_revision: nextVal,
                        });
                      }
                    }}
                    className={`px-3 py-1.5 rounded-xl border text-xs flex items-center gap-1 cursor-pointer transition ${
                      needsRev[q.id] ?? past?.needs_revision
                        ? 'border-indigo-500 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                        : 'border-[var(--ng-border)] text-[var(--ng-muted)]'
                    }`}
                  >
                    <Flag className="w-3 h-3" />
                    <span>Needs Revision</span>
                  </button>
                </div>

                {past && (
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-medium ${
                      past.is_correct ? 'text-[var(--ng-learning)]' : 'text-red-500'
                    }`}
                  >
                    {past.is_correct ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                    {past.is_correct ? 'Marked Correct' : 'Review Recommended'}
                  </span>
                )}
              </div>

              {isRevealed && (
                <div className="ng-enter mt-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-1.5 text-xs md:text-sm">
                  <div className="font-semibold text-emerald-800 dark:text-emerald-300">
                    Answer: {q.correctAnswer}
                  </div>
                  <p className="text-[var(--ng-text)] leading-relaxed">{q.explanation}</p>
                  {options.length === 0 && (
                    <div className="flex items-center gap-2 pt-1.5">
                      <span className="text-[11px] text-[var(--ng-muted)]">Self-grade:</span>
                      <button
                        type="button"
                        onClick={() => handleCheckAnswer(q, true)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] cursor-pointer"
                      >
                        Got it right
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCheckAnswer(q, false)}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] cursor-pointer"
                      >
                        Need more practice
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
