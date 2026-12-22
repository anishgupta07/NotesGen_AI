import React, { useState } from 'react';
import {
  Download,
  LogIn,
  LogOut,
  Maximize2,
  Minimize2,
  Moon,
  PanelLeft,
  PanelRight,
  Settings,
  Sun,
} from 'lucide-react';
import { ChatDetail, NotesFontMode, ThemeMode, User } from '../../types';
import { getChatTitle } from '../../utils/chatTitle';

interface TopNavProps {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  activeChat: ChatDetail | null;
  onNewNotes: () => void;
  showLeftPanel: boolean;
  showRightPanel: boolean;
  onToggleLeftPanel: () => void;
  onToggleRightPanel: () => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  theme: ThemeMode;
  notesFont: NotesFontMode;
  onToggleTheme: () => void;
  onExportPdf: (options: {
    theme: ThemeMode;
    style: NotesFontMode;
    mode: 'detailed' | 'revision';
    chapterOnly: boolean;
  }) => Promise<void>;
  user: User | null;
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
  showRightPanel,
  onToggleLeftPanel,
  onToggleRightPanel,
  focusMode,
  onToggleFocusMode,
  theme,
  notesFont,
  onToggleTheme,
  onExportPdf,
  user,
  onOpenAuth,
  onOpenSettings,
  onLogout,
}) => {
  const [pdfMenuOpen, setPdfMenuOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const triggerExport = async (
    exportStyle: NotesFontMode,
    exportMode: 'detailed' | 'revision',
    chapterOnly: boolean
  ) => {
    setExporting(true);
    setPdfMenuOpen(false);
    try {
      await onExportPdf({ theme, style: exportStyle, mode: exportMode, chapterOnly });
    } finally {
      setExporting(false);
    }
  };

  return (
    <header className="h-14 border-b border-[var(--ng-border)] bg-[var(--ng-bg)] px-4 flex items-center justify-between gap-3 shrink-0 z-20 select-none">
      <div className="flex items-center gap-2.5 min-w-0">
        {!isSidebarOpen && (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="p-2 rounded-lg text-[var(--ng-muted)] hover:text-[var(--ng-text)] hover:bg-[var(--ng-surface-alt)] cursor-pointer"
            title="Open sidebar"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={onNewNotes}
          className="font-serif font-bold text-base text-[var(--ng-text)] hover:text-[var(--ng-accent)] cursor-pointer shrink-0"
        >
          NotesGen AI
        </button>

        {activeChat && (
          <div className="hidden sm:flex items-center gap-1.5 text-xs text-[var(--ng-muted)] truncate">
            <span>/</span>
            <span className="font-medium text-[var(--ng-text)] truncate max-w-[260px]">
              {getChatTitle(activeChat)}
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {activeChat && (
          <>
            <button
              type="button"
              onClick={onToggleLeftPanel}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer ${
                showLeftPanel && !focusMode
                  ? 'border-[var(--ng-accent)]/40 bg-[var(--ng-surface)] text-[var(--ng-text)]'
                  : 'border-[var(--ng-border)] text-[var(--ng-muted)]'
              }`}
              title="Toggle chapter navigation"
            >
              <PanelLeft className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleRightPanel}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer ${
                showRightPanel && !focusMode
                  ? 'border-[var(--ng-accent)]/40 bg-[var(--ng-surface)] text-[var(--ng-text)]'
                  : 'border-[var(--ng-border)] text-[var(--ng-muted)]'
              }`}
              title="Toggle study companion"
            >
              <PanelRight className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleFocusMode}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--ng-border)] hover:border-[var(--ng-accent)] text-xs flex items-center gap-1 cursor-pointer"
              title="Toggle full-screen focus mode"
            >
              {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span className="hidden md:inline">{focusMode ? 'Exit Focus' : 'Focus'}</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setPdfMenuOpen(!pdfMenuOpen)}
                disabled={exporting}
                className="px-3 py-1.5 rounded-xl bg-[var(--ng-text)] text-[var(--ng-bg)] text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{exporting ? 'Exporting...' : 'Export PDF'}</span>
              </button>

              {pdfMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] shadow-xl p-1.5 z-40 text-xs space-y-0.5">
                  <button
                    type="button"
                    onClick={() => triggerExport(notesFont, 'detailed', false)}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--ng-surface-alt)] cursor-pointer"
                  >
                    Full Lecture · Standard PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerExport('handwritten', 'detailed', false)}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--ng-surface-alt)] cursor-pointer"
                  >
                    Full Lecture · Handwritten Style
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerExport(notesFont, 'revision', false)}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--ng-surface-alt)] cursor-pointer"
                  >
                    Quick Revision PDF
                  </button>
                  {activeChat.structured_notes?.chapters?.length ? (
                    <button
                      type="button"
                      onClick={() => triggerExport(notesFont, 'detailed', true)}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--ng-surface-alt)] cursor-pointer"
                    >
                      Current Chapter Only PDF
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          </>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          className="p-2 rounded-lg border border-[var(--ng-border)] text-[var(--ng-muted)] hover:text-[var(--ng-text)] cursor-pointer"
          title="Toggle light/dark theme"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4 text-[var(--ng-accent)]" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="p-2 rounded-lg border border-[var(--ng-border)] text-[var(--ng-muted)] hover:text-[var(--ng-text)] cursor-pointer"
          title="Workspace Settings"
        >
          <Settings className="w-4 h-4" />
        </button>

        {user ? (
          <button
            type="button"
            onClick={onLogout}
            className="px-3 py-1.5 rounded-xl border border-[var(--ng-border)] hover:border-red-500 text-xs flex items-center gap-1.5 cursor-pointer"
            title="Sign out"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Sign Out</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-3.5 py-1.5 rounded-xl bg-[var(--ng-button)] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign In</span>
          </button>
        )}
      </div>
    </header>
  );
};
