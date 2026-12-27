import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';
import {
  createFolderApi,
  deleteBookmarkApi,
  deleteChatSession,
  deleteFolderApi,
  discoverPlaylist,
  fetchFolders,
  renameFolderApi,
  updateChatSession,
} from './api';
import { LoginPage, SignupPage } from './components/auth/AuthPages';
import { CommandAction, CommandPalette } from './components/layout/CommandPalette';
import { Sidebar, SidebarNavKey } from './components/layout/Sidebar';
import { TopNav } from './components/layout/TopNav';
import { GenerationProgress } from './components/generation/GenerationProgress';
import { HeroInput } from './components/generation/HeroInput';
import { LibraryView } from './components/library/LibraryView';
import { ChapterNavigation } from './components/notes/ChapterNavigation';
import { NotesViewer, type CenterTab } from './components/notes/NotesViewer';
import { ThemeSettings } from './components/settings/ThemeSettings';
import { BottomActionPill } from './components/study/BottomActionPill';
import { CompanionTab, StudyCompanion } from './components/study/StudyCompanion';
import { getLectureVideoId, PipMiniPlayer } from './components/study/VideoPlayer';
import { type BoardAction, WhiteboardModal } from './components/study/WhiteboardModal';
import {
  type BoardViewMode,
  SPLIT_WIDTH_KEY,
  boardStorageKey,
  renderBoardSnapshotDataUrl,
  type StoredBoard,
} from './utils/whiteboard';
import type { FlowLayoutGraph } from './utils/flow';
import { useActiveLecture } from './hooks/useActiveLecture';
import { useJobStream } from './hooks/useJobStream';
import { useThemePreferences } from './hooks/useThemePreferences';
import { useWorkspaceSession } from './hooks/useWorkspaceSession';
import { GenerationJob, User } from './types';
import { getChatTitle } from './utils/chatTitle';
import { clearPrintPageMeta, setPrintPageMeta, waitForPrintReady, type PrintExportOptions } from './utils/print';

function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export const App: React.FC = () => {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [activeNav, setActiveNav] = useState<SidebarNavKey>('home');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [showLeftPanel, setShowLeftPanel] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [showDrawer, setShowDrawer] = useState(false);
  const [companionTab, setCompanionTab] = useState<CompanionTab>('ask');
  const [prefillPrompt, setPrefillPrompt] = useState<string | undefined>(undefined);
  const [showMiniPlayer, setShowMiniPlayer] = useState(false);
  const [boardMode, setBoardMode] = useState<BoardViewMode>('notes');
  const [splitPct, setSplitPct] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(SPLIT_WIDTH_KEY));
      return saved >= 30 && saved <= 70 ? saved : 50;
    } catch {
      return 50;
    }
  });
  const [boardAction, setBoardAction] = useState<BoardAction | null>(null);
  const actionSeqRef = useRef(0);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const [attachedSketch, setAttachedSketch] = useState<{ dataUrl: string; label: string } | null>(null);
  const leftBeforeBoardRef = useRef(false);
  const [focusMode, setFocusMode] = useState(false);
  const [printMode, setPrintMode] = useState<PrintExportOptions | null>(null);
  const printRestoreRef = useRef<{
    theme: 'light' | 'dark';
    tab: CenterTab;
    title: string;
    scrollTop: number;
  } | null>(null);

  useEffect(() => () => {
    clearPrintPageMeta();
  }, []);

  const restoreAfterPrint = () => {
    const snap = printRestoreRef.current;
    printRestoreRef.current = null;
    clearPrintPageMeta();
    setPrintMode(null);
    if (snap) {
      document.documentElement.setAttribute('data-theme', snap.theme);
      document.title = snap.title;
      lecture.setCenterTab(snap.tab);
      requestAnimationFrame(() => {
        document.getElementById('ws-main-scroll')?.scrollTo({ top: snap.scrollTop });
      });
    }
  };

  const handleExportPdf = async (opts: PrintExportOptions) => {
    if (!lecture.activeChat) return;
    const chatTitle = getChatTitle(lecture.activeChat);
    const scrollEl = document.getElementById('ws-main-scroll');
    printRestoreRef.current = {
      theme,
      tab: lecture.centerTab,
      title: document.title,
      scrollTop: scrollEl?.scrollTop ?? 0,
    };

    document.documentElement.setAttribute('data-theme', 'light');
    document.title = `${chatTitle} - NotesGen AI`;
    setPrintPageMeta(chatTitle);
    lecture.setCenterTab(opts.mode === 'revision' ? 'revise' : 'understand');
    setPrintMode(opts);

    window.addEventListener('afterprint', restoreAfterPrint, { once: true });
    try {
      await waitForPrintReady('ws-main-scroll');
      window.print();
    } catch (err) {
      window.removeEventListener('afterprint', restoreAfterPrint);
      restoreAfterPrint();
      throw err;
    }
  };

  const prefsRef = useRef<(user: User) => void>(() => {});
  const jobsLoadedRef = useRef<(jobs: GenerationJob[]) => void>(() => {});
  const resetWorkspaceRef = useRef<() => void>(() => {});

  const session = useWorkspaceSession({
    onApplyPreferences: (user) => prefsRef.current(user),
    onJobsLoaded: (jobs) => jobsLoadedRef.current(jobs),
    onResetWorkspace: () => resetWorkspaceRef.current(),
  });

  const { theme, notesFont, applyUserPreferences, toggleTheme, changeNotesFont } =
    useThemePreferences(session.currentUser);

  const lecture = useActiveLecture({
    currentUser: session.currentUser,
    showLogin: session.showLogin,
    setErrorMessage,
    setQuota: session.setQuota,
    setBookmarks: session.setBookmarks,
    setPracticeHistory: session.setPracticeHistory,
    onChatProgressUpdated: (chatId, progress) =>
      session.setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, progress } : c))),
    onEnsureRightPanelVisible: () => {
      setShowMiniPlayer(true);
    },
  });

  const hasVideo = Boolean(lecture.activeChat && getLectureVideoId(lecture.activeChat));

  // Keep drawer, mini-player & board reset when switching or clearing lectures
  useEffect(() => {
    setShowDrawer(false);
    setShowMiniPlayer(false);
    setBoardMode('notes');
    setAttachedSketch(null);
    leftBeforeBoardRef.current = false;
    setPrefillPrompt(undefined);
  }, [lecture.activeChat?.id]);

  // Global keyboard shortcuts: Cmd/Ctrl+K for Command Palette, Escape to close drawer/palette
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsCommandOpen((open) => !open);
      } else if (event.key === 'Escape') {
        if (isCommandOpen) {
          setIsCommandOpen(false);
        } else if (showDrawer) {
          setShowDrawer(false);
          document.getElementById('toggle-tutor')?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCommandOpen, showDrawer]);

  const jobs = useJobStream({
    currentUser: session.currentUser,
    showLogin: session.showLogin,
    setErrorMessage,
    setSessionError: session.setSessionError,
    refreshWorkspaceData: session.refreshWorkspaceData,
    onJobCompleted: (chatId) => lecture.handleSelectChat(chatId, 'understand'),
    onClearActiveChat: () => lecture.setActiveChat(null),
  });

  useEffect(() => {
    prefsRef.current = applyUserPreferences;
    jobsLoadedRef.current = jobs.syncLoadedJobs;
    resetWorkspaceRef.current = () => {
      jobs.resetJobs();
      lecture.setActiveChat(null);
    };
  });

  const runAction = async (action: () => Promise<void>, fallback: string) => {
    try {
      setErrorMessage(null);
      await action();
    } catch (err: unknown) {
      setErrorMessage(messageOf(err, fallback));
    }
  };

  const handleNewNotes = () => {
    lecture.setActiveChat(null);
    setActiveNav('home');
    setErrorMessage(null);
  };

  const setWorkspaceBoardMode = (next: BoardViewMode) => {
    setBoardMode((prev) => {
      if (prev === next) return prev;
      if (prev === 'notes' && next !== 'notes') {
        leftBeforeBoardRef.current = showLeftPanel;
        setShowLeftPanel(false);
      } else if (prev !== 'notes' && next === 'notes') {
        if (leftBeforeBoardRef.current) {
          setShowLeftPanel(true);
          leftBeforeBoardRef.current = false;
        }
      }
      return next;
    });
  };

  const openDrawer = (tab: CompanionTab = 'ask', prompt?: string) => {
    setCompanionTab(tab);
    setPrefillPrompt(prompt);
    setShowDrawer(true);
  };

  const handleToggleBoardFromPill = () => {
    if (boardMode === 'notes') {
      const mobile = window.innerWidth < 640;
      setWorkspaceBoardMode(mobile ? 'full' : 'split');
    } else {
      setWorkspaceBoardMode('notes');
    }
  };

  const handleEditDiagramOnBoard = (graph: FlowLayoutGraph, title: string) => {
    if (boardMode === 'notes') setWorkspaceBoardMode(window.innerWidth < 640 ? 'full' : 'split');
    setBoardAction({ id: ++actionSeqRef.current, kind: 'import_flow', graph, title });
  };

  const handlePinCardToBoard = (title: string, text: string) => {
    if (boardMode === 'notes') setWorkspaceBoardMode(window.innerWidth < 640 ? 'full' : 'split');
    setBoardAction({ id: ++actionSeqRef.current, kind: 'pin_sticky', title, text });
  };

  const handleReviewSketch = (dataUrl: string, scopeLabel: string) => {
    setAttachedSketch({ dataUrl, label: scopeLabel });
    openDrawer('ask', `Review my ${scopeLabel} sketch against the lecture concepts. Point out missing layers, edge cases, or mistakes.`);
  };

  const startSplitResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: PointerEvent) => {
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.max(30, Math.min(70, Math.round(pct * 10) / 10));
      setSplitPct(clamped);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      try {
        localStorage.setItem(SPLIT_WIDTH_KEY, String(splitPctRef.current));
      } catch {
        // Ignore storage errors
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const splitPctRef = useRef(splitPct);
  splitPctRef.current = splitPct;

  const jumpToChapter = (chapterId: string) => {
    lecture.handleSelectChapter(chapterId);
    lecture.setCenterTab('understand');
    if (window.innerWidth < 1024) setShowLeftPanel(false);
    window.setTimeout(() => {
      document.getElementById(`chapter-${chapterId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const commandActions = useMemo<CommandAction[]>(() => {
    const items: CommandAction[] = [
      { id: 'home', label: 'Back to Home Dashboard', tag: 'Page', run: handleNewNotes },
      { id: 'board-split', label: 'Open Board (Split)', tag: 'Board', run: () => setWorkspaceBoardMode(window.innerWidth < 640 ? 'full' : 'split') },
      { id: 'board-full', label: 'Expand Board (Full)', tag: 'Board', run: () => setWorkspaceBoardMode('full') },
      { id: 'board-close', label: 'Close Board', tag: 'Board', run: () => setWorkspaceBoardMode('notes') },
      { id: 'library', label: 'Open My Library', tag: 'Page', run: () => { lecture.setActiveChat(null); setActiveNav('library'); } },
      { id: 'bookmarks', label: 'Open Bookmarks', tag: 'Page', run: () => { lecture.setActiveChat(null); setActiveNav('bookmarks'); } },
      { id: 'theme', label: 'Toggle Dark / Warm Editorial Theme', tag: 'Theme', run: () => void toggleTheme() },
      { id: 'settings', label: 'Open Workspace Settings', tag: 'Settings', run: () => setIsSettingsOpen(true) },
    ];

    if (lecture.activeChat) {
      items.unshift(
        { id: 'review-sketch', label: 'Review Sketch with Ask AI', tag: 'AI', run: () => {
          if (!lecture.activeChat) return;
          const chId = lecture.activeChapter?.id;
          const chRaw = chId ? localStorage.getItem(boardStorageKey(lecture.activeChat.id, 'chapter', chId)) : null;
          const fullRaw = localStorage.getItem(boardStorageKey(lecture.activeChat.id, 'full'));
          const chosen = chRaw || fullRaw;
          if (chosen) {
            try {
              const parsed = JSON.parse(chosen) as Partial<StoredBoard>;
              const url = parsed.elements?.length ? renderBoardSnapshotDataUrl(parsed.elements, parsed.bg || 'dots', theme, 1280) : null;
              if (url) {
                handleReviewSketch(url, chRaw ? (lecture.activeChapter?.title || 'Chapter') : 'Full Lecture');
                return;
              }
            } catch { /* fall through */ }
          }
          setWorkspaceBoardMode(window.innerWidth < 640 ? 'full' : 'split');
        }},
        { id: 'ask', label: 'Open Ask AI (Study Companion)', tag: 'Drawer', run: () => openDrawer('ask') },
        { id: 'notes', label: 'Open Notes (Study Companion)', tag: 'Drawer', run: () => openDrawer('notes') },
        { id: 'saved', label: 'Open Saved Bookmarks', tag: 'Drawer', run: () => openDrawer('saved') },
        { id: 'focus', label: focusMode ? 'Exit Focus Mode' : 'Toggle Focus Mode', tag: 'Layout', run: () => setFocusMode((f) => !f) },
        { id: 'tab-understand', label: 'Workspace: Understand Tab', tag: 'Tab', run: () => lecture.setCenterTab('understand') },
        { id: 'tab-revise', label: 'Workspace: Revise & Flashcards', tag: 'Tab', run: () => lecture.setCenterTab('revise') },
        { id: 'tab-practice', label: 'Workspace: Practice Quiz', tag: 'Tab', run: () => lecture.setCenterTab('practice') },
        { id: 'tab-source', label: 'Workspace: Source Transcript', tag: 'Tab', run: () => lecture.setCenterTab('source') },
        ...lecture.chapters.map((ch, idx) => ({
          id: `ch-${ch.id}`,
          label: `Ch ${idx + 1}: ${ch.title}`,
          tag: 'Chapter',
          run: () => jumpToChapter(ch.id),
        }))
      );
      if (hasVideo) {
        items.splice(3, 0, {
          id: 'watch',
          label: 'Toggle Mini-Player (Watch)',
          tag: 'Video',
          run: () => setShowMiniPlayer((v) => !v),
        });
      }
    } else {
      items.push(
        ...session.chats.slice(0, 8).map((c) => ({
          id: `chat-${c.id}`,
          label: getChatTitle(c),
          tag: c.subject || 'Lecture',
          run: () => void lecture.handleSelectChat(c.id, 'understand'),
        }))
      );
    }

    return items;
  }, [lecture.activeChat, lecture.activeChapter, lecture.chapters, focusMode, hasVideo, session.chats, theme, boardMode, showLeftPanel]);

  if (!session.currentUser) {
    if (session.authPage === 'signup') {
      return <SignupPage onSuccess={session.handleAuthSuccess} theme={theme} onToggleTheme={() => void toggleTheme()} />;
    }
    if (session.authPage === 'login') {
      return (
        <LoginPage
          onSuccess={session.handleAuthSuccess}
          notice={session.authNotice}
          theme={theme}
          onToggleTheme={() => void toggleTheme()}
        />
      );
    }
    return (
      <main className="grid min-h-dvh place-content-center gap-4 text-center text-[var(--text-primary)] dot-grid">
        {session.sessionError ? (
          <>
            <p className="text-sm text-[var(--text-body)]">Could not reach your library. Your session is saved.</p>
            <button type="button" className="text-[var(--accent)] underline cursor-pointer" onClick={() => void session.initSession()}>
              Retry
            </button>
            <button type="button" className="text-xs text-[var(--text-muted)] cursor-pointer" onClick={session.handleLogout}>
              Log out
            </button>
          </>
        ) : (
          <p role="status" className="text-sm text-[var(--text-body)]">Opening your library...</p>
        )}
      </main>
    );
  }

  return (
    <div
      data-theme={printMode ? 'light' : theme}
      className="ng-workspace relative flex h-dvh w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] dot-grid antialiased"
    >
      {/* Drifting Ambient Mesh Glow */}
      <div className="ambient-bg print:hidden" aria-hidden="true">
        <div className="ambient-orb orb-1" />
        <div className="ambient-orb orb-2" />
        <div className="ambient-orb orb-3" />
      </div>

      <CommandPalette
        isOpen={isCommandOpen}
        onClose={() => setIsCommandOpen(false)}
        actions={commandActions}
      />

      <ThemeSettings
        user={session.currentUser}
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        theme={theme}
        notesFont={notesFont}
        quota={session.quota}
        onChangeTheme={toggleTheme}
        onChangeNotesFont={changeNotesFont}
      />

      {!lecture.activeChat && boardMode !== 'notes' && (
        <div className="print:hidden fixed inset-0 z-[140]">
          <WhiteboardModal
            lectureId="global"
            lectureTitle="Quick Scratchpad"
            appTheme={theme}
            viewMode="full"
            onModeChange={(next) => setBoardMode(next === 'notes' ? 'notes' : 'full')}
          />
        </div>
      )}

      {/* Home / Library Left Sidebar (hidden while inside a lecture workspace so workspace is a clean 2-pane layout) */}
      {!lecture.activeChat && !focusMode && (
        <>
          {sidebarOpen && (
            <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setSidebarOpen(false)} />
          )}
          <div
            className={`fixed inset-y-0 left-0 z-40 lg:relative transition-all duration-200 ${
              sidebarOpen ? 'w-[264px] translate-x-0' : 'w-0 -translate-x-full lg:w-0 overflow-hidden'
            }`}
          >
            <Sidebar
              chats={session.chats}
              folders={session.folders}
              activeChatId={null}
              activeNav={activeNav}
              selectedFolderId={selectedFolderId}
              searchQuery={searchQuery}
              user={session.currentUser}
              onSearchChange={setSearchQuery}
              onNavigate={(nav) => {
                lecture.setActiveChat(null);
                setActiveNav(nav);
                if (nav === 'home') setSelectedFolderId(null);
                if (window.innerWidth < 1024) setSidebarOpen(false);
              }}
              onSelectFolder={setSelectedFolderId}
              onCreateFolder={(name) =>
                runAction(async () => {
                  const f = await createFolderApi(name);
                  session.setFolders((prev) => [...prev, f]);
                }, 'Failed to create folder')
              }
              onSelectChat={(id) => {
                void lecture.handleSelectChat(id, 'understand');
                if (window.innerWidth < 1024) setSidebarOpen(false);
              }}
              onNewNotes={handleNewNotes}
              onOpenCommandPalette={() => setIsCommandOpen(true)}
              onOpenSettings={() => setIsSettingsOpen(true)}
              onOpenAuth={() => session.showLogin()}
              onLogout={session.handleLogout}
              onToggleSidebar={() => setSidebarOpen(false)}
            />
          </div>
        </>
      )}

      <div className="relative z-10 flex-1 flex flex-col min-w-0 h-dvh overflow-hidden">
        <TopNav
          quota={session.quota}
          onQuotaUpdate={session.setQuota}
          isSidebarOpen={sidebarOpen && !focusMode}
          onToggleSidebar={() => {
            if (focusMode) setFocusMode(false);
            setSidebarOpen((v) => !v);
          }}
          activeChat={lecture.activeChat}
          onNewNotes={handleNewNotes}
          showLeftPanel={showLeftPanel}
          hasChapters={lecture.chapters.length > 0}
          showRightPanel={showDrawer}
          showMiniPlayer={showMiniPlayer}
          boardMode={boardMode}
          hasVideo={hasVideo}
          onToggleLeftPanel={() => {
            leftBeforeBoardRef.current = false;
            setFocusMode(false);
            setShowLeftPanel((v) => !v);
          }}
          onToggleRightPanel={() => {
            if (showDrawer) setShowDrawer(false);
            else openDrawer('ask');
          }}
          onToggleMiniPlayer={() => setShowMiniPlayer((v) => !v)}
          onBoardModeChange={setWorkspaceBoardMode}
          onOpenCommandPalette={() => setIsCommandOpen(true)}
          focusMode={focusMode}
          onToggleFocusMode={() => setFocusMode((v) => !v)}
          theme={theme}
          notesFont={notesFont}
          onToggleTheme={() => void toggleTheme()}
          onExportPdf={(opts) => runAction(() => handleExportPdf(opts), 'Failed to export PDF')}
          user={session.currentUser}
          onOpenAuth={() => session.showLogin()}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onLogout={session.handleLogout}
        />

        {!jobs.activeJob && !lecture.activeChat && jobs.interrupted.length > 0 && (
          <div className="print:hidden max-h-24 overflow-auto text-xs px-5 py-2 border-b hairline glass-panel">
            {jobs.interrupted.map((job) => (
              <button
                key={job.id}
                type="button"
                className="block text-[var(--accent)] hover:underline truncate max-w-full cursor-pointer"
                onClick={() => jobs.attachJobStream(job)}
              >
                Review unfinished lecture • {job.metadata?.title || job.source_input}
              </button>
            ))}
          </div>
        )}

        {session.sessionError && (
          <div role="alert" className="p-3 text-center text-xs text-[var(--text-body)] border-b hairline glass-panel">
            Could not load your workspace. Your session is saved.{' '}
            <button type="button" className="text-[var(--accent)] underline cursor-pointer" onClick={() => void session.initSession()}>
              Retry
            </button>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="print:hidden mx-4 mt-3 px-4 py-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-500 dark:text-rose-300 text-xs flex items-center justify-between gap-2 shrink-0"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="break-words">{errorMessage}</span>
            </div>
            <button type="button" onClick={() => setErrorMessage(null)} aria-label="Dismiss error" className="p-1 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <main className="flex-1 overflow-hidden">
          {lecture.isLoadingDetail ? (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--accent)]" />
            </div>
          ) : jobs.activeJob && !lecture.activeChat ? (
            <div className="h-full overflow-y-auto">
              <GenerationProgress
                job={jobs.activeJob}
                theme={theme}
                resuming={jobs.isResumingJob}
                onResume={jobs.handleResumeJob}
                onCancel={jobs.handleCancelJob}
                onBackHome={() => {
                  jobs.detachStream();
                  setActiveNav('home');
                }}
              />
            </div>
          ) : lecture.activeChat ? (
            /* 2-Pane Study Workspace (NO permanent right sidebar) */
            <div className="h-full flex overflow-hidden relative">
              {!focusMode && showLeftPanel && lecture.chapters.length > 0 && (
                <>
                  <div
                    className="print:hidden fixed inset-0 z-30 bg-black/40 lg:hidden"
                    onClick={() => setShowLeftPanel(false)}
                  />
                  <div className="print:hidden fixed inset-y-14 left-0 z-40 w-[min(280px,86vw)] lg:static lg:z-auto shrink-0 h-[calc(100dvh-3.5rem)] lg:h-full overflow-hidden shadow-xl lg:shadow-none">
                    <ChapterNavigation
                      key={lecture.activeChat.id}
                      chapters={lecture.chapters}
                      activeChapterId={lecture.activeChapterId}
                      understoodChapters={lecture.activeChat.progress?.understood_chapters || []}
                      onSelectChapter={jumpToChapter}
                      onSelectConcept={(cid, conceptId) => {
                        lecture.handleSelectConcept(cid, conceptId);
                        if (window.innerWidth < 1024) setShowLeftPanel(false);
                      }}
                      onToggleUnderstood={lecture.handleToggleUnderstood}
                      onSeekTimestamp={lecture.handleSeekTimestamp}
                    />
                  </div>
                </>
              )}

              <div ref={splitContainerRef} className="flex-1 min-w-0 h-full flex overflow-hidden relative">
                {/* Reading Column (hidden in Full Board mode on desktop & mobile when Board active on narrow screens) */}
                <div
                  style={boardMode === 'split' ? ({ '--notes-pct': `${splitPct}%` } as React.CSSProperties) : undefined}
                  className={
                    boardMode === 'full' && !printMode
                      ? 'hidden print:block print:w-full relative flex-1 min-w-0 h-full overflow-hidden'
                      : boardMode === 'split' && !printMode
                        ? 'hidden sm:block sm:w-[var(--notes-pct)] print:block print:w-full relative shrink-0 min-w-0 h-full overflow-hidden'
                        : 'relative flex-1 min-w-0 h-full overflow-hidden'
                  }
                >
                  <NotesViewer
                    rebuilding={jobs.isSubmittingJob}
                    onRebuild={(chat) =>
                      jobs.handleStartYouTube({
                        url: chat.structured_notes?.source.url || chat.video_url,
                        style: chat.note_style,
                        language: chat.language,
                        timeline_mode: 'full',
                        folder_id: chat.folder_id || undefined,
                      })
                    }
                    key={lecture.activeChat.id}
                    chat={lecture.activeChat}
                    theme={printMode ? 'light' : theme}
                    notesFont={printMode ? printMode.style : notesFont}
                    printMode={
                      printMode
                        ? { active: true, chapterOnly: printMode.chapterOnly, chapterPageBreak: printMode.chapterPageBreak }
                        : null
                    }
                    activeTab={lecture.centerTab}
                    onChangeTab={lecture.setCenterTab}
                    activeChapterId={lecture.activeChapterId}
                    onSelectChapter={lecture.handleSelectChapter}
                    onSeekTimestamp={lecture.handleSeekTimestamp}
                    onOpenPlayer={() => setShowMiniPlayer(true)}
                    currentSeconds={lecture.seekSeconds ?? 0}
                    onAskSection={(prompt) => openDrawer('ask', prompt)}
                    onFlow={lecture.handleGenerateFlow}
                    onDiagramChange={lecture.handleSaveDiagram}
                    onEditOnBoard={handleEditDiagramOnBoard}
                    onPinToBoard={handlePinCardToBoard}
                    onOpenBoard={() => setWorkspaceBoardMode(window.innerWidth < 640 ? 'full' : 'split')}
                    onBookmarkConcept={lecture.handleBookmarkConcept}
                    onSubmitPracticeAttempt={lecture.handleSubmitPracticeAttempt}
                    onToggleUnderstood={lecture.handleToggleUnderstood}
                    understoodChapters={lecture.activeChat.progress?.understood_chapters || []}
                    bookmarkedConceptIds={lecture.bookmarkedConceptIds}
                  />

                  {/* Floating Bottom Action Pill (centered within reading column) */}
                  <BottomActionPill
                    hasVideo={hasVideo}
                    onAskAi={() => openDrawer('ask')}
                    onOpenNotes={() => openDrawer('notes')}
                    onOpenWhiteboard={handleToggleBoardFromPill}
                    onToggleWatch={() => setShowMiniPlayer((v) => !v)}
                    onOpenCommandPalette={() => setIsCommandOpen(true)}
                  />
                </div>

                {/* Draggable Split Divider (double-click resets to 50/50) */}
                {boardMode === 'split' && (
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Resize notes and whiteboard split"
                    title="Drag to resize · Double-click to reset 50/50"
                    onPointerDown={startSplitResize}
                    onDoubleClick={() => {
                      setSplitPct(50);
                      try { localStorage.setItem(SPLIT_WIDTH_KEY, '50'); } catch { /* ignore */ }
                    }}
                    className="print:hidden hidden sm:flex w-2 shrink-0 items-center justify-center cursor-col-resize bg-[var(--border)]/30 hover:bg-indigo-500/35 active:bg-indigo-500/55 transition-colors z-20"
                  >
                    <span className="w-0.5 h-10 rounded-full bg-[var(--border-strong)]" />
                  </div>
                )}

                {/* Progressive Whiteboard Pane (Split or Full) */}
                {boardMode !== 'notes' && (
                  <div className="print:hidden flex-1 min-w-0 h-full overflow-hidden">
                    <WhiteboardModal
                      lectureId={lecture.activeChat.id}
                      chapterId={lecture.activeChapter?.id}
                      chapterIndex={Math.max(0, lecture.chapters.findIndex((c) => c.id === lecture.activeChapter?.id))}
                      lectureTitle={getChatTitle(lecture.activeChat)}
                      appTheme={theme}
                      viewMode={boardMode}
                      onModeChange={setWorkspaceBoardMode}
                      onReviewSketch={handleReviewSketch}
                      pendingAction={boardAction}
                      onActionHandled={(id) => setBoardAction((prev) => (prev?.id === id ? null : prev))}
                    />
                  </div>
                )}
              </div>

              {/* Slide-Over 3-Tab Study Companion Drawer (closed by default) */}
              <StudyCompanion
                key={lecture.activeChat.id}
                visible={showDrawer}
                activeTab={companionTab}
                onChangeTab={setCompanionTab}
                onClose={() => {
                  setShowDrawer(false);
                  document.getElementById('toggle-tutor')?.focus();
                }}
                theme={theme}
                chat={lecture.activeChat}
                activeChapter={lecture.activeChapter}
                currentSeconds={lecture.seekSeconds ?? 0}
                prefillPrompt={prefillPrompt}
                attachedSketch={attachedSketch}
                onClearSketch={() => setAttachedSketch(null)}
                onSendMessage={lecture.handleSendChatMessage}
                isSendingChat={lecture.sendingChatId === lecture.activeChat.id}
                onSavePersonalNote={lecture.handleSavePersonalNote}
                onDeleteBookmark={lecture.handleDeleteBookmarkFromChat}
                onSeekTimestamp={lecture.handleSeekTimestamp}
                onJumpToChapter={jumpToChapter}
              />

              {/* Floating PiP Mini-Player (hidden by default) */}
              <PipMiniPlayer
                visible={showMiniPlayer}
                chat={lecture.activeChat}
                seekToSeconds={lecture.seekSeconds}
                seekTrigger={lecture.seekTrigger}
                onMinimize={() => setShowMiniPlayer(false)}
                onClose={() => setShowMiniPlayer(false)}
                onScrollTop={() => {
                  document.getElementById('ws-main-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            </div>
          ) : activeNav !== 'home' ? (
            <div className="h-full overflow-y-auto">
              <LibraryView
                mode={activeNav}
                chats={session.chats}
                folders={session.folders}
                bookmarks={session.bookmarks}
                practiceHistory={session.practiceHistory}
                selectedFolderId={selectedFolderId}
                searchQuery={searchQuery}
                onSelectChat={(id, tab) => lecture.handleSelectChat(id, tab || 'understand')}
                onRenameChat={(id, newTitle) =>
                  runAction(async () => {
                    const updated = await updateChatSession(id, { title: newTitle });
                    session.setChats((prev) => prev.map((c) => (c.id === id ? { ...c, title: updated.title } : c)));
                  }, 'Failed to rename lecture')
                }
                onChangeChatFolder={(id, folderId, subject) =>
                  runAction(async () => {
                    const updated = await updateChatSession(id, { folder_id: folderId, subject });
                    session.setChats((prev) =>
                      prev.map((c) =>
                        c.id === id ? { ...c, folder_id: updated.folder_id, subject: updated.subject } : c
                      )
                    );
                    fetchFolders().then(session.setFolders).catch(() => {});
                  }, 'Failed to move lecture')
                }
                onDeleteChat={(id) =>
                  runAction(async () => {
                    await deleteChatSession(id);
                    session.setChats((prev) => prev.filter((c) => c.id !== id));
                  }, 'Failed to delete lecture')
                }
                onDeleteBookmark={(id) =>
                  runAction(async () => {
                    await deleteBookmarkApi(id);
                    session.setBookmarks((prev) => prev.filter((b) => b.id !== id));
                  }, 'Failed to delete bookmark')
                }
                onRenameFolder={(id, name) =>
                  runAction(async () => {
                    const updated = await renameFolderApi(id, name);
                    session.setFolders((prev) =>
                      prev.map((f) =>
                        f.id === id ? { ...f, name: updated.name, subject: updated.subject } : f
                      )
                    );
                  }, 'Failed to rename folder')
                }
                onDeleteFolder={(id) =>
                  runAction(async () => {
                    await deleteFolderApi(id);
                    session.setFolders((prev) => prev.filter((f) => f.id !== id));
                    session.setChats((prev) => prev.map((c) => (c.folder_id === id ? { ...c, folder_id: null } : c)));
                    setSelectedFolderId(null);
                  }, 'Failed to delete folder')
                }
                onClearFolderFilter={() => setSelectedFolderId(null)}
              />
            </div>
          ) : (
            <div className="h-full overflow-y-auto">
              <HeroInput
                onStartYouTube={jobs.handleStartYouTube}
                onDiscoverPlaylist={discoverPlaylist}
                onStartPlaylistQueue={jobs.handleStartPlaylistQueue}
                onStartUpload={jobs.handleStartUpload}
                isSubmitting={jobs.isSubmittingJob}
                recentChats={session.chats}
                folders={session.folders}
                practiceHistory={session.practiceHistory}
                onSelectChat={(id) => lecture.handleSelectChat(id, 'understand')}
                onSelectFolderFilter={(fId) => {
                  setSelectedFolderId(fId);
                  setActiveNav('library');
                }}
              />
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default App;
