import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Home,
  LogIn,
  LogOut,
  Maximize2,
  Minimize2,
  Moon,
  PanelLeft,
  PenTool,
  Play,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import { ChatDetail, NotesFontMode, ThemeMode, User, UserQuota } from '../../types';
import type { BoardViewMode } from '../../utils/whiteboard';
import { UsageButton } from './UsageButton';
import { getChatTitle } from '../../utils/chatTitle';

interface TopNavProps {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  activeChat: ChatDetail | null;
  onNewNotes: () => void;
  showLeftPanel: boolean;
  hasChapters: boolean;
  showRightPanel: boolean;
  showMiniPlayer: boolean;
  boardMode: BoardViewMode;
  hasVideo: boolean;
  onToggleLeftPanel: () => void;
  onToggleRightPanel: () => void;
  onToggleMiniPlayer: () => void;
  onBoardModeChange: (mode: BoardViewMode) => void;
  onOpenCommandPalette: () => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  theme: ThemeMode;
  notesFont: NotesFontMode;
  onToggleTheme: () => void;
  onExportPdf: (options: {
    style: NotesFontMode;
    mode: 'detailed' | 'revision';
    chapterOnly: boolean;
    chapterPageBreak: boolean;
  }) => Promise<void>;
  user: User | null;
  quota: UserQuota | null;
  onQuotaUpdate: (quota: UserQuota) => void;
  onOpenAuth: () => void;
  onOpenSettings: () => void;
  onLogout: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  isSidebarOpen,
  onToggleSidebar,
  activeChat,
  onNewNotes,
  showLeftPanel,
  hasChapters,
  showRightPanel,
  showMiniPlayer,
  boardMode,
  hasVideo,
  onToggleLeftPanel,
  onToggleRightPanel,
  onToggleMiniPlayer,
  onBoardModeChange,
  onOpenCommandPalette,
  focusMode,
  onToggleFocusMode,
  theme,
  notesFont,
  onToggleTheme,
  onExportPdf,
  user,
  quota,
  onQuotaUpdate,
  onOpenAuth,
  onOpenSettings,
  onLogout,
}) => {
  const [pdfMenuOpen, setPdfMenuOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [chapterPageBreak, setChapterPageBreak] = useState(false);
  const pdfMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pdfMenuOpen) return;
    const onOutside = (e: PointerEvent) => {
      if (!pdfMenuRef.current?.contains(e.target as Node)) setPdfMenuOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPdfMenuOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [pdfMenuOpen]);

  const triggerExport = async (
    exportStyle: NotesFontMode,
    exportMode: 'detailed' | 'revision',
    chapterOnly: boolean
  ) => {
    setExporting(true);
    setPdfMenuOpen(false);
    try {
      await onExportPdf({ style: exportStyle, mode: exportMode, chapterOnly, chapterPageBreak });
    } finally {
      setExporting(false);
    }
  };

  const hasSavedItems = Boolean(activeChat?.bookmarks?.length);

  return (
    <header className="print:hidden h-14 pt-[env(safe-area-inset-top)] box-content border-b hairline glass-panel px-2 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-2 shrink-0 z-20 select-none">
      <div className="flex items-center gap-2 min-w-0">
        {activeChat ? (
          hasChapters && (
            <button
              type="button"
              onClick={onToggleLeftPanel}
              aria-label="Toggle chapters sidebar"
              title="Toggle chapters sidebar"
              className={`p-2 rounded-lg transition cursor-pointer ${
                showLeftPanel && !focusMode
                  ? 'bg-indigo-500/12 text-[var(--accent)]'
                  : 'text-[var(--text-body)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <PanelLeft className="w-4 h-4" />
            </button>
          )
        ) : (
          !isSidebarOpen && (
            <button
              type="button"
              onClick={onToggleSidebar}
              aria-label="Open sidebar"
              title="Open sidebar"
              className="p-2 rounded-lg text-[var(--text-body)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
          )
        )}

        <button
          type="button"
          onClick={onNewNotes}
          className={`${activeChat ? 'hidden sm:flex' : 'flex'} items-center gap-2 shrink-0 hover:opacity-90 transition cursor-pointer`}
          title="Back to Home"
        >
          <img src="/favicon.svg" alt="" className="w-7 h-7 rounded-lg shrink-0" />
          <span className="font-display font-bold text-sm tracking-tight text-[var(--text-primary)]">
            NotesGen <span className="text-[var(--accent)]">AI</span>
          </span>
        </button>

        {activeChat && (
          <div className="hidden md:flex items-center gap-2 text-xs text-[var(--text-muted)] truncate">
            <span>/</span>
            <span className="text-[var(--text-body)] truncate max-w-[240px]">
              {getChatTitle(activeChat)}
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        {activeChat && (
          <>
            {hasVideo && (
              <button
                type="button"
                onClick={onToggleMiniPlayer}
                aria-pressed={showMiniPlayer}
                title="Toggle Mini-Player"
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer ${
                  showMiniPlayer
                    ? 'border-rose-500/35 bg-rose-500/10 text-rose-400'
                    : 'hairline text-[var(--text-body)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Play className="w-3.5 h-3.5 text-rose-400" fill="currentColor" />
                <span className="hidden sm:inline">Watch</span>
              </button>
            )}

            <button
              type="button"
              id="toggle-tutor"
              aria-controls="study-companion"
              aria-expanded={showRightPanel}
              aria-label="Open Study Companion drawer"
              title="Open Study Companion Drawer"
              onClick={onToggleRightPanel}
              className="relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 hover:bg-indigo-500/20 text-xs font-medium text-[var(--accent)] transition cursor-pointer icon-spark-hover"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Study Companion</span>
              {hasSavedItems && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
            </button>

            <button
              type="button"
              onClick={onToggleFocusMode}
              title="Toggle Focus Mode"
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border hairline hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-body)] hover:text-[var(--text-primary)] transition cursor-pointer"
            >
              {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span className="hidden md:inline">{focusMode ? 'Exit Focus' : 'Focus'}</span>
            </button>

            <div ref={pdfMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={pdfMenuOpen}
                onClick={() => setPdfMenuOpen((v) => !v)}
                disabled={exporting}
                className="px-2 sm:px-2.5 py-1.5 rounded-lg border hairline bg-transparent hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-body)] hover:text-[var(--text-primary)] hidden sm:flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                title="Export PDF"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">{exporting ? 'Exporting...' : 'Export PDF'}</span>
              </button>

              {pdfMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-56 rounded-2xl elevated-card p-1.5 z-40 text-xs space-y-0.5 animate-enter"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => triggerExport('standard', 'detailed', false)}
                    className="w-full text-left px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition"
                  >
                    Full Lecture · Standard PDF
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => triggerExport('handwritten', 'detailed', false)}
                    className="w-full text-left px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition"
                  >
                    Full Lecture · Handwritten Style
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => triggerExport(notesFont, 'revision', false)}
                    className="w-full text-left px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition"
                  >
                    Quick Revision PDF
                  </button>
                  {activeChat.structured_notes?.chapters?.length ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => triggerExport(notesFont, 'detailed', true)}
                      className="w-full text-left px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition"
                    >
                      Current Chapter Only PDF
                    </button>
                  ) : null}
                  {activeChat.structured_notes?.chapters && activeChat.structured_notes.chapters.length > 1 && (
                    <label className="mt-1 pt-1.5 px-3 pb-1 border-t hairline flex items-center gap-2 text-[11px] text-[var(--text-body)] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={chapterPageBreak}
                        onChange={(e) => setChapterPageBreak(e.target.checked)}
                        className="accent-indigo-500 cursor-pointer"
                      />
                      <span>Page break per chapter</span>
                    </label>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {activeChat ? (
          <>
            <div
              role="group"
              aria-label="Workspace layout mode"
              className="inline-flex p-0.5 rounded-lg border hairline bg-[var(--bg-subtle)] text-[11px] font-medium"
            >
              {(['notes', 'split', 'full'] as const).map((mode) => {
                const active = boardMode === mode;
                const hideOnMobile = mode === 'split';
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onBoardModeChange(mode)}
                    className={`${hideOnMobile ? 'hidden sm:inline-flex' : 'inline-flex'} items-center px-2.5 py-1 rounded-md capitalize transition cursor-pointer ${
                      active
                        ? 'bg-indigo-500 text-white shadow-sm'
                        : 'text-[var(--text-body)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {mode === 'full' ? (
                      <>
                        <span className="sm:hidden">Board</span>
                        <span className="hidden sm:inline">Full</span>
                      </>
                    ) : (
                      mode
                    )}
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={() => onBoardModeChange(boardMode === 'notes' ? 'full' : 'notes')}
            aria-label={boardMode !== 'notes' ? 'Close Whiteboard' : 'Open Whiteboard'}
            aria-pressed={boardMode !== 'notes'}
            title="Whiteboard (handwriting & shapes)"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer icon-draw-hover ${
              boardMode !== 'notes'
                ? 'border-indigo-500/45 bg-indigo-500/15 text-[var(--accent)]'
                : 'hairline bg-transparent hover:bg-[var(--bg-hover)] text-[var(--text-body)] hover:text-[var(--text-primary)]'
            }`}
          >
            <PenTool className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span className="hidden lg:inline">Board</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Open command palette"
          title="Command Palette (⌘K)"
          className="hidden md:inline-flex items-center px-2 py-1.5 rounded-lg border hairline bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] font-mono text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition cursor-pointer"
        >
          ⌘K
        </button>

        {user && (
          <div className={activeChat ? 'hidden sm:block' : 'block'}>
            <UsageButton key={user.id} quota={quota} onUpdate={onQuotaUpdate} />
          </div>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle light or dark theme"
          title="Toggle Theme"
          className="p-2 rounded-lg border hairline hover:bg-[var(--bg-hover)] text-[var(--text-body)] hover:text-[var(--text-primary)] transition cursor-pointer icon-spin-hover"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        {activeChat ? (
          <button
            type="button"
            onClick={onNewNotes}
            aria-label="Back to Home"
            title="Back to Home"
            className="p-2 rounded-lg border hairline hover:bg-[var(--bg-hover)] text-[var(--text-body)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            <Home className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Workspace settings"
            title="Settings"
            className="p-2 rounded-lg border hairline hover:bg-[var(--bg-hover)] text-[var(--text-body)] hover:text-[var(--text-primary)] transition cursor-pointer icon-spin-hover"
          >
            <Settings className="w-4 h-4" />
          </button>
        )}

        {user ? (
          !activeChat && (
            <button
              type="button"
              onClick={onLogout}
              title="Sign out"
              className="px-3 py-1.5 rounded-lg border hairline hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400 text-xs font-medium text-[var(--text-body)] flex items-center gap-1.5 transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Sign Out</span>
            </button>
          )
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-3.5 py-1.5 rounded-lg ng-brand-gradient text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign In</span>
          </button>
        )}
      </div>
    </header>
  );
};
