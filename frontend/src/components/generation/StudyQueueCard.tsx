import React, { useMemo } from 'react';
import { ArrowLeft, CheckCircle2, Clock, ListVideo, Scissors, Sparkles, Trash2 } from 'lucide-react';
import type { ChatSummary, PlaylistVideoItem } from '../../types';
import { formatSeconds } from '../../utils/formatTime';
import {
  type StudyQueueState,
  type VideoPart,
  buildVideoParts,
  findChatForVideo,
} from '../../utils/studyQueue';

interface StudyQueueCardProps {
  queue: StudyQueueState;
  savedPlaylistBack?: Extract<StudyQueueState, { kind: 'playlist' }> | null;
  startedPartKeys: Set<string>;
  recentChats: ChatSummary[];
  isSubmitting: boolean;
  onChangeSliceMinutes: (mins: 10 | 15 | 20) => void;
  onSplitPlaylistVideo: (video: PlaylistVideoItem) => void;
  onBackToPlaylist: () => void;
  onGenerateVideo: (video: PlaylistVideoItem) => void;
  onGeneratePart: (queue: Extract<StudyQueueState, { kind: 'parts' }>, part: VideoPart) => void;
  onOpenChat: (chatId: string) => void;
  onClearQueue: () => void;
}

export const StudyQueueCard: React.FC<StudyQueueCardProps> = ({
  queue,
  savedPlaylistBack,
  startedPartKeys,
  recentChats,
  isSubmitting,
  onChangeSliceMinutes,
  onSplitPlaylistVideo,
  onBackToPlaylist,
  onGenerateVideo,
  onGeneratePart,
  onOpenChat,
  onClearQueue,
}) => {
  const parts = useMemo(
    () =>
      queue.kind === 'parts'
        ? buildVideoParts(queue.videoId, queue.durationSeconds, queue.sliceMinutes)
        : [],
    [queue]
  );

  const doneCount = useMemo(() => {
    if (queue.kind === 'playlist') {
      return queue.videos.filter((v) => Boolean(findChatForVideo(recentChats, v.video_id))).length;
    }
    return parts.filter((p) => startedPartKeys.has(p.key)).length;
  }, [queue, recentChats, parts, startedPartKeys]);

  const totalCount = queue.kind === 'playlist' ? queue.videos.length : parts.length;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  return (
    <section className="elevated-card rounded-2xl p-4 sm:p-5 mb-8 space-y-4 ng-enter">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {queue.kind === 'parts' && savedPlaylistBack && (
              <button
                type="button"
                onClick={onBackToPlaylist}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border hairline text-[10px] font-medium text-[var(--text-body)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <ArrowLeft className="w-3 h-3" />
                Playlist
              </button>
            )}
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
              {queue.kind === 'playlist' ? <ListVideo className="w-3.5 h-3.5" /> : <Scissors className="w-3.5 h-3.5" />}
              {queue.kind === 'playlist' ? 'Playlist Queue · Manual' : 'Long Video Parts Queue'}
            </span>
          </div>
          <h2 className="font-display text-base sm:text-lg font-bold truncate text-[var(--text-primary)]">
            {queue.title}
          </h2>
          <p className="text-[11px] text-[var(--text-muted)]">
            {queue.kind === 'playlist'
              ? 'Click Generate on any lecture below — only that video starts.'
              : `Total length ${formatSeconds(queue.durationSeconds)}${queue.durationSeconds > 3600 ? ' (over 60 min limit)' : ''}. Generate one part at a time for sharper notes.`}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {queue.kind === 'parts' && (
            <div className="inline-flex p-0.5 rounded-lg border hairline bg-[var(--bg-subtle)] text-[11px] font-mono">
              {([10, 15, 20] as const).map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => onChangeSliceMinutes(mins)}
                  className={`px-2 py-1 rounded-md cursor-pointer transition ${
                    queue.sliceMinutes === mins
                      ? 'bg-indigo-500 text-white font-semibold'
                      : 'text-[var(--text-body)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {mins}m
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={onClearQueue}
            title="Clear queue"
            aria-label="Clear queue"
            className="p-2 rounded-lg border hairline text-[var(--text-muted)] hover:text-rose-400 hover:border-rose-500/35 transition cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      {totalCount > 0 && (
        <div className="space-y-1.5">
          <div className="h-1.5 w-full rounded-full bg-[var(--bg-hover)] overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="flex items-center justify-between font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
            <span>
              {doneCount} / {totalCount} {queue.kind === 'playlist' ? 'generated' : 'started'}
            </span>
            <span>{pct}%</span>
          </div>
        </div>
      )}

      {/* Queue Rows */}
      <div className="max-h-80 overflow-y-auto overscroll-y-contain divide-y hairline rounded-xl border hairline bg-[var(--bg-subtle)]">
        {queue.kind === 'playlist'
          ? queue.videos.map((v, idx) => {
              const existing = findChatForVideo(recentChats, v.video_id);
              const dur = v.duration_seconds ?? 0;
              const isOverLimit = dur > 3600;
              const isLong = dur > 1200;

              return (
                <div
                  key={v.video_id}
                  className="p-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 text-xs hover:bg-[var(--bg-hover)]/50 transition"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="font-mono text-[11px] text-[var(--text-muted)] w-6 text-right shrink-0 tabular-nums">
                      {idx + 1}.
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[var(--text-primary)] truncate">{v.title}</div>
                      <div className="flex flex-wrap items-center gap-2 mt-0.5 font-mono text-[10px]">
                        {dur > 0 && (
                          <span
                            className={`inline-flex items-center gap-1 ${
                              isOverLimit ? 'text-amber-500 dark:text-amber-400 font-semibold' : 'text-[var(--text-muted)]'
                            }`}
                          >
                            <Clock className="w-2.5 h-2.5" />
                            {formatSeconds(dur)}
                            {isOverLimit && ' · split required'}
                          </span>
                        )}
                        {existing && (
                          <span className="inline-flex items-center gap-1 text-[var(--emerald)]">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            Generated
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                    {isLong && (
                      <button
                        type="button"
                        onClick={() => onSplitPlaylistVideo(v)}
                        className="px-2.5 py-1.5 rounded-lg border hairline text-[11px] font-medium text-[var(--text-body)] hover:text-[var(--accent)] hover:border-indigo-500/40 inline-flex items-center gap-1 transition cursor-pointer"
                        title="Split long video into 10/15/20 min parts"
                      >
                        <Scissors className="w-3 h-3" />
                        <span>Split</span>
                      </button>
                    )}

                    {existing ? (
                      <button
                        type="button"
                        onClick={() => onOpenChat(existing.id)}
                        className="px-3 py-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-[var(--emerald)] text-[11px] font-semibold hover:bg-emerald-500/20 transition cursor-pointer"
                      >
                        Open Notes
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isSubmitting || isOverLimit}
                        onClick={() => onGenerateVideo(v)}
                        title={isOverLimit ? 'Use Split to generate in parts under 60 min' : 'Generate notes for this video'}
                        className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 disabled:opacity-40 text-white text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Generate</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          : parts.map((part) => {
              const started = startedPartKeys.has(part.key);
              return (
                <div
                  key={part.key}
                  className="p-3 flex items-center justify-between gap-2.5 text-xs hover:bg-[var(--bg-hover)]/50 transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md bg-indigo-500/12 text-[var(--accent)] shrink-0">
                      {part.label}
                    </span>
                    <div className="min-w-0">
                      <div className="font-mono text-xs text-[var(--text-primary)] tabular-nums">
                        {part.startTime} – {part.endTime}
                      </div>
                      {started && (
                        <div className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--emerald)] mt-0.5">
                          <CheckCircle2 className="w-2.5 h-2.5" />
                          Started / Generated
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => onGeneratePart(queue, part)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer shrink-0 disabled:opacity-40 ${
                      started
                        ? 'border hairline text-[var(--text-body)] hover:bg-[var(--bg-hover)]'
                        : 'bg-indigo-500 hover:bg-indigo-600 text-white'
                    }`}
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>{started ? 'Regenerate' : 'Generate'}</span>
                  </button>
                </div>
              );
            })}
      </div>
    </section>
  );
};
