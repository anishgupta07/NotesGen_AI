import React, { useMemo, useState } from 'react';
import { Clock, Flag } from 'lucide-react';
import { PracticeAttempt, PracticeQuestion } from '../../types';
import { formatSeconds } from '../../utils/formatTime';
import { RichInlineText } from '../notes/RichInlineText';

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

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function matchesAnswer(selected: string, correct: string, options: string[]): boolean {
  const s = selected.trim().toLowerCase();
  const c = correct.trim().toLowerCase();
  if (!s) return false;
  if (s === c) return true;
  // Support letter-only correctAnswer values (e.g. "B" matching option index 1)
  if (/^[a-f]$/.test(c)) {
    const idx = c.charCodeAt(0) - 97;
    if (options[idx] && options[idx].trim().toLowerCase() === s) return true;
  }
  return false;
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
  const [hideSaved, setHideSaved] = useState(false);

  const latestAttemptByQ = useMemo(() => {
    if (hideSaved) return {};
    const map: Record<string, PracticeAttempt> = {};
    for (const a of attempts) {
      if (!map[a.question_id]) {
        map[a.question_id] = a;
      }
    }
    return map;
  }, [attempts, hideSaved]);

  const stats = useMemo(() => {
    const attemptedCount = Object.keys(latestAttemptByQ).length;
    const correctCount = Object.values(latestAttemptByQ).filter((a) => a.is_correct).length;
    const accuracy = attemptedCount ? Math.round((correctCount / attemptedCount) * 100) : 0;
    return { attemptedCount, correctCount, accuracy };
  }, [latestAttemptByQ]);

  const handleCheckAnswer = async (q: PracticeQuestion, overrideCorrect?: boolean) => {
    const past = latestAttemptByQ[q.id];
    const options =
      q.type === 'true_false' && (!q.options || q.options.length === 0)
        ? ['True', 'False']
        : q.options || [];
    const userAns = (answers[q.id] ?? past?.selected_answer ?? '').trim();
    const isMcqOrTf = q.type === 'mcq' || q.type === 'true_false';

    if (isMcqOrTf || typeof overrideCorrect === 'boolean') {
      const isCorrect =
        typeof overrideCorrect === 'boolean'
          ? overrideCorrect
          : matchesAnswer(userAns, q.correctAnswer, options);
      setHideSaved(false);
      await onSubmitAttempt({
        question_id: q.id,
        concept_id: q.conceptId || undefined,
        selected_answer: userAns || undefined,
        is_correct: isCorrect,
        needs_revision: needsRev[q.id] ?? !isCorrect,
      });
    }
    setRevealed((prev) => ({ ...prev, [q.id]: true }));
  };

  const resetLocal = () => {
    setAnswers({});
    setRevealed({});
    setNeedsRev({});
    setHideSaved(true);
  };

  if (questions.length === 0) {
    return (
      <div className="elevated-card rounded-2xl p-8 text-center text-sm text-[var(--text-muted)]">
        No practice questions were attached to this lecture. Try asking AI in the Study Companion to quiz yourself!
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-enter text-[var(--text-primary)]">
      {/* KPI Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
          <span className="px-3 py-1.5 rounded-full elevated-card tabular-nums">
            Attempted: <strong>{stats.attemptedCount}/{questions.length}</strong>
          </span>
          <span className="px-3 py-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 text-[var(--emerald)] tabular-nums">
            Correct: <strong>{stats.correctCount}</strong>
          </span>
          <span className="px-3 py-1.5 rounded-full border border-indigo-500/25 bg-indigo-500/10 text-[var(--accent)] tabular-nums">
            Accuracy: <strong>{stats.accuracy}%</strong>
          </span>
        </div>

        {(stats.attemptedCount > 0 || Object.keys(revealed).length > 0) && (
          <button
            type="button"
            onClick={resetLocal}
            className="px-3 py-1.5 rounded-lg border hairline text-xs font-medium text-[var(--text-body)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
          >
            Reset Quiz
          </button>
        )}
      </div>

      {/* Question Cards */}
      <div className="space-y-5">
        {questions.map((q, idx) => {
          const past = latestAttemptByQ[q.id];
          const isRevealed = Boolean(revealed[q.id] || past);
          const selected = answers[q.id] ?? past?.selected_answer ?? '';
          const options =
            q.type === 'true_false' && (!q.options || q.options.length === 0)
              ? ['True', 'False']
              : q.options || [];
          const isFlagged = needsRev[q.id] ?? past?.needs_revision ?? false;
          const glowClass = past
            ? past.is_correct
              ? 'glow-correct'
              : 'glow-wrong'
            : '';

          return (
            <div
              key={q.id}
              className={`elevated-card rounded-2xl p-5 space-y-4 transition-all ${glowClass}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                  <span className="font-semibold text-[var(--accent)] uppercase">
                    Q{idx + 1} &middot; {q.type.replace('_', ' ')}
                  </span>
                  <span className="px-2 py-0.5 rounded-full border hairline capitalize text-[var(--text-body)]">
                    {q.difficulty}
                  </span>
                  {typeof q.timestamp === 'number' && onSeekTimestamp && (
                    <button
                      type="button"
                      onClick={() => onSeekTimestamp(q.timestamp!)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-500/12 text-[var(--accent)] hover:bg-indigo-500/20 cursor-pointer transition"
                    >
                      <Clock className="w-3 h-3" />
                      {formatSeconds(q.timestamp)}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const nextVal = !isFlagged;
                    setNeedsRev((prev) => ({ ...prev, [q.id]: nextVal }));
                    if (past) {
                      void onSubmitAttempt({
                        question_id: q.id,
                        concept_id: q.conceptId || undefined,
                        selected_answer: selected || undefined,
                        is_correct: past.is_correct,
                        needs_revision: nextVal,
                      });
                    }
                  }}
                  className={`inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                    isFlagged
                      ? 'border-amber-500/40 bg-amber-500/12 text-[var(--amber)]'
                      : 'hairline text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Flag className="w-3 h-3" />
                  <span>{isFlagged ? 'Flagged' : 'Flag for Revision'}</span>
                </button>
              </div>

              <h3 className="font-display text-base font-semibold leading-snug text-[var(--text-primary)]">
                <RichInlineText text={q.question} allowHighlight={false} />
              </h3>

              {options.length > 0 ? (
                <div className="space-y-2">
                  {options.map((opt, optIdx) => {
                    const isSelected = selected === opt;
                    const isRightOpt = matchesAnswer(opt, q.correctAnswer, options);
                    let cls = 'hairline bg-[var(--bg-subtle)] hover:border-indigo-500/50';
                    let badgeCls = 'bg-[var(--bg-hover)] text-[var(--text-body)]';

                    if (isRevealed) {
                      if (isRightOpt) {
                        cls = 'border-emerald-500 bg-emerald-500/12';
                        badgeCls = 'bg-emerald-500 text-white';
                      } else if (isSelected) {
                        cls = 'border-rose-500 bg-rose-500/12';
                        badgeCls = 'bg-rose-500 text-white';
                      }
                    } else if (isSelected) {
                      cls = 'border-indigo-500 bg-indigo-500/10';
                      badgeCls = 'bg-indigo-500 text-white';
                    }

                    return (
                      <button
                        key={optIdx}
                        type="button"
                        disabled={isRevealed && Boolean(past)}
                        onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                        className={`w-full flex items-center gap-3 text-left px-4 py-3 rounded-xl border transition cursor-pointer disabled:cursor-default ${cls}`}
                      >
                        <span className={`font-mono text-xs font-semibold w-6 h-6 shrink-0 rounded-md flex items-center justify-center transition ${badgeCls}`}>
                          {LETTERS[optIdx] || optIdx + 1}
                        </span>
                        <span className="text-sm text-[var(--text-primary)]">
                          <RichInlineText text={opt} allowHighlight={false} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <textarea
                  rows={3}
                  value={selected}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  placeholder="Write your attempt in your own words before revealing the answer..."
                  className="w-full rounded-xl border hairline bg-[var(--bg-subtle)] p-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-indigo-500 transition"
                />
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCheckAnswer(q)}
                  disabled={!selected.trim() || (isRevealed && Boolean(past))}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold transition cursor-pointer disabled:cursor-default ${
                    isRevealed && past
                      ? 'bg-[var(--bg-hover)] text-[var(--text-muted)]'
                      : 'bg-indigo-500 hover:bg-indigo-600 disabled:opacity-40 text-white'
                  }`}
                >
                  {isRevealed && past ? 'Checked' : 'Check Answer'}
                </button>
              </div>

              {isRevealed && (
                <div className="p-4 rounded-xl border border-indigo-500/25 bg-indigo-500/[0.06] space-y-2 animate-enter">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] font-semibold">
                    AI Explanation &middot; Answer: <span className="text-[var(--emerald)]"><RichInlineText text={q.correctAnswer} allowHighlight={false} /></span>
                  </div>
                  <p className="text-xs sm:text-sm text-[var(--text-body)] leading-relaxed"><RichInlineText text={q.explanation} /></p>
                  {options.length === 0 && (
                    <div className="flex items-center gap-2 pt-1.5">
                      <span className="font-mono text-[10px] text-[var(--text-muted)] uppercase">Self-grade:</span>
                      <button
                        type="button"
                        onClick={() => void handleCheckAnswer(q, true)}
                        className="px-3 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/12 text-[var(--emerald)] text-xs font-semibold hover:bg-emerald-500/20 cursor-pointer transition"
                      >
                        Got it right
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCheckAnswer(q, false)}
                        className="px-3 py-1 rounded-lg border border-amber-500/30 bg-amber-500/12 text-[var(--amber)] text-xs font-semibold hover:bg-amber-500/20 cursor-pointer transition"
                      >
                        Need practice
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
