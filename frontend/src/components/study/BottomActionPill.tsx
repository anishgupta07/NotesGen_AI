import React from 'react';
import { NotebookPen, PenTool, Play, Sparkles } from 'lucide-react';

interface BottomActionPillProps {
  hasVideo: boolean;
  onAskAi: () => void;
  onOpenNotes: () => void;
  onOpenWhiteboard: () => void;
  onToggleWatch: () => void;
  onOpenCommandPalette: () => void;
}

export const BottomActionPill: React.FC<BottomActionPillProps> = ({
  hasVideo,
  onAskAi,
  onOpenNotes,
  onOpenWhiteboard,
  onToggleWatch,
  onOpenCommandPalette,
}) => {
  return (
    <div className="print:hidden absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-2xl">
      <div className="h-[52px] px-2 sm:px-2.5 rounded-full glass-panel border hairline shadow-2xl flex items-center gap-1 sm:gap-2">
        <button
          type="button"
          onClick={onAskAi}
          className="flex-1 min-w-0 h-9 px-3 sm:px-3.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] flex items-center gap-2 text-left text-xs sm:text-sm text-[var(--text-muted)] transition truncate cursor-pointer icon-spark-hover"
        >
          <Sparkles className="w-4 h-4 text-[var(--accent)] shrink-0" />
          <span className="truncate">
            <span className="sm:hidden">Ask AI...</span>
            <span className="hidden sm:inline">Ask AI about this lecture...</span>
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenNotes}
          title="Open Notes"
          aria-label="Open Notes"
          className="h-9 min-w-9 px-2 sm:px-3 rounded-full hover:bg-[var(--bg-hover)] flex items-center justify-center gap-1.5 text-xs font-medium text-[var(--text-body)] hover:text-[var(--text-primary)] transition cursor-pointer shrink-0"
        >
          <NotebookPen className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Notes</span>
        </button>

        <button
          type="button"
          onClick={onOpenWhiteboard}
          title="Open Whiteboard (handwriting & shapes)"
          aria-label="Open Whiteboard"
          className="h-9 min-w-9 px-2 sm:px-3 rounded-full hover:bg-[var(--bg-hover)] flex items-center justify-center gap-1.5 text-xs font-medium text-[var(--text-body)] hover:text-[var(--text-primary)] transition cursor-pointer icon-draw-hover shrink-0"
        >
          <PenTool className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span className="hidden sm:inline">Board</span>
        </button>

        {hasVideo && (
          <button
            type="button"
            onClick={onToggleWatch}
            title="Toggle Watch Player"
            aria-label="Toggle Watch Player"
            className="h-9 min-w-9 px-2 sm:px-3 rounded-full hover:bg-[var(--bg-hover)] flex items-center justify-center gap-1.5 text-xs font-medium text-[var(--text-body)] hover:text-[var(--text-primary)] transition cursor-pointer shrink-0"
          >
            <Play className="w-3.5 h-3.5 text-rose-400" fill="currentColor" />
            <span className="hidden sm:inline">Watch</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenCommandPalette}
          title="Command Palette (⌘K)"
          className="hidden sm:inline-flex items-center justify-center h-9 px-2.5 rounded-full bg-[var(--bg-hover)] text-[11px] font-mono text-[var(--text-body)] hover:text-[var(--text-primary)] transition cursor-pointer shrink-0"
        >
          ⌘K
        </button>
      </div>
    </div>
  );
};
