import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Minus, Play, X } from 'lucide-react';
import { ChatDetail } from '../../types';
import { getChatTitle } from '../../utils/chatTitle';
import { formatSeconds } from '../../utils/formatTime';

export function getLectureVideoId(chat: ChatDetail): string | null {
  const metaId = chat.source_metadata?.videoId;
  if (metaId && /^[0-9A-Za-z_-]{11}$/.test(metaId)) return metaId;
  const raw = chat.video_url || '';
  const match = raw.match(/(?:v=|youtu\.be\/|shorts\/|live\/)([0-9A-Za-z_-]{11})/);
  return match ? match[1] : null;
}

interface VideoStripProps {
  chat: ChatDetail;
  currentSeconds: number;
  onOpenPlayer: () => void;
}

export const VideoStrip: React.FC<VideoStripProps> = ({ chat, currentSeconds, onOpenPlayer }) => {
  const total = chat.source_metadata?.durationSeconds || 0;
  const pct = total > 0 ? Math.min(100, Math.round((currentSeconds / total) * 100)) : 0;
  const channel = chat.source_metadata?.channel;
  const title = getChatTitle(chat);

  return (
    <div className="print:hidden elevated-card rounded-2xl p-2.5 sm:p-3 flex items-center gap-2.5 sm:gap-3.5">
      <button
        type="button"
        onClick={onOpenPlayer}
        title="Open mini-player"
        aria-label="Open lecture video player"
        className="relative w-[68px] h-[40px] sm:w-[84px] sm:h-[48px] shrink-0 rounded-lg overflow-hidden border hairline group cursor-pointer"
      >
        <svg viewBox="0 0 84 48" className="w-full h-full block" aria-hidden="true">
          <defs>
            <linearGradient id="ng-strip-grad" x1="0" y1="0" x2="84" y2="48" gradientUnits="userSpaceOnUse">
              <stop stopColor="#1E1B4B" />
              <stop offset="1" stopColor="#083344" />
            </linearGradient>
          </defs>
          <rect width="84" height="48" fill="url(#ng-strip-grad)" />
          <circle cx="68" cy="12" r="22" fill="#6366F1" fillOpacity="0.35" />
          <circle cx="16" cy="40" r="18" fill="#06B6D4" fillOpacity="0.25" />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="w-7 h-7 rounded-full bg-rose-600/90 group-hover:scale-110 transition flex items-center justify-center shadow">
            <Play className="w-3 h-3 text-white ml-0.5" fill="currentColor" />
          </span>
        </span>
      </button>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-xs sm:text-sm font-semibold truncate text-[var(--text-primary)]">
            {title}
            {channel && <span className="hidden sm:inline text-[var(--text-muted)] font-normal"> · {channel}</span>}
          </span>
          <span className="font-mono text-[11px] text-[var(--text-muted)] shrink-0 tabular-nums">
            {formatSeconds(currentSeconds)}
            {total > 0 ? ` / ${formatSeconds(total)}` : ''}
          </span>
        </div>
        <div className="h-1 w-full rounded-full bg-[var(--bg-hover)] overflow-hidden">
          <div
            className="h-full rounded-full bg-indigo-500 transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <button
        type="button"
        onClick={onOpenPlayer}
        className="shrink-0 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[var(--bg-hover)] hover:bg-indigo-500/15 hover:text-[var(--accent)] text-[11px] sm:text-xs font-medium text-[var(--text-primary)] transition cursor-pointer"
      >
        <span className="sm:hidden">Play</span>
        <span className="hidden sm:inline">Open Player</span>
      </button>
    </div>
  );
};

interface PipMiniPlayerProps {
  visible: boolean;
  chat: ChatDetail;
  seekToSeconds: number | null;
  seekTrigger: number;
  onMinimize: () => void;
  onClose: () => void;
  onScrollTop: () => void;
}

export const PipMiniPlayer: React.FC<PipMiniPlayerProps> = ({
  visible,
  chat,
  seekToSeconds,
  seekTrigger,
  onMinimize,
  onClose,
  onScrollTop,
}) => {
  const videoId = getLectureVideoId(chat);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [start] = useState(() => Math.max(0, Math.floor(seekToSeconds ?? 0)));

  useEffect(() => {
    if (!visible || seekToSeconds === null || !iframeRef.current?.contentWindow) return;
    try {
      iframeRef.current.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'seekTo', args: [Math.max(0, seekToSeconds), true] }),
        'https://www.youtube.com'
      );
      iframeRef.current.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
        'https://www.youtube.com'
      );
    } catch {
      // Cross-origin postMessage guard
    }
  }, [visible, seekToSeconds, seekTrigger]);

  if (!visible || !videoId) return null;

  const initialStart = seekToSeconds !== null ? Math.max(0, Math.floor(seekToSeconds)) : start;
  const total = chat.source_metadata?.durationSeconds || 0;

  return (
    <div
      className="print:hidden fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-3 sm:right-5 z-40 w-[min(320px,calc(100vw-1.5rem))] rounded-2xl overflow-hidden elevated-card animate-enter"
      role="region"
      aria-label="Floating lecture video player"
    >
      <div className="relative aspect-video w-full bg-black">
        <iframe
          ref={iframeRef}
          className="w-full h-full"
          src={`https://www.youtube.com/embed/${videoId}?enablejsapi=1&rel=0&start=${initialStart}`}
          title={getChatTitle(chat)}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
        <div className="absolute top-2 right-2 flex items-center gap-1 z-10">
          <button
            type="button"
            onClick={onMinimize}
            title="Minimize player"
            aria-label="Minimize player"
            className="p-1.5 rounded-md bg-black/60 hover:bg-black/85 text-white transition cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close player"
            aria-label="Close player"
            className="p-1.5 rounded-md bg-black/60 hover:bg-rose-600 text-white transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="px-3 py-2.5 bg-[var(--bg-card-solid)] border-t hairline flex items-center justify-between gap-2 text-[11px] font-mono">
        <span className="text-[var(--text-body)] truncate flex-1">{getChatTitle(chat)}</span>
        <div className="flex items-center gap-2 shrink-0 text-[var(--text-muted)]">
          {total > 0 && <span className="tabular-nums">{formatSeconds(seekToSeconds ?? 0)} / {formatSeconds(total)}</span>}
          <button
            type="button"
            onClick={onScrollTop}
            title="Back to top"
            aria-label="Scroll to top"
            className="p-1 rounded hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
