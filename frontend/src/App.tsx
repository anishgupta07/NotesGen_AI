import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';
import {
  createFolderApi,
  deleteBookmarkApi,
  deleteChatSession,
  deleteFolderApi,
  discoverPlaylist,
  downloadLecturePdf,
  fetchFolders,
  renameFolderApi,
  updateChatSession,
} from './api';
import { LoginPage, SignupPage } from './components/auth/AuthPages';
import { ChapterNavigation } from './components/notes/ChapterNavigation';
import { GenerationProgress } from './components/generation/GenerationProgress';
import { HeroInput } from './components/generation/HeroInput';
import { LibraryView } from './components/library/LibraryView';
import { NotesViewer } from './components/notes/NotesViewer';
import { Sidebar, SidebarNavKey } from './components/layout/Sidebar';
import { StudyCompanion } from './components/study/StudyCompanion';
import { ThemeSettings } from './components/settings/ThemeSettings';
import { TopNav } from './components/layout/TopNav';
import { useActiveLecture } from './hooks/useActiveLecture';
import { useJobStream } from './hooks/useJobStream';
import { useThemePreferences } from './hooks/useThemePreferences';
import { useWorkspaceSession } from './hooks/useWorkspaceSession';
import { GenerationJob, User } from './types';
import { getChatTitle } from './utils/chatTitle';

function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export const App: React.FC = () => {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [activeNav, setActiveNav] = useState<SidebarNavKey>('home');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [showLeftPanel, setShowLeftPanel] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(false);
  const [focusMode, setFocusMode] = useState(false);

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
      setFocusMode(false);
      setShowRightPanel(true);
    },
  });

  useEffect(() => setShowRightPanel(false), [lecture.activeChat?.id]);

  useEffect(() => {
    if (!showRightPanel) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowRightPanel(false);
        document.getElementById('toggle-tutor')?.focus();
      }
    };
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [showRightPanel]);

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

  if (!session.currentUser) {
    if (session.authPage === 'signup') return <SignupPage onSuccess={session.handleAuthSuccess} />;
    if (session.authPage === 'login') {
      return <LoginPage onSuccess={session.handleAuthSuccess} notice={session.authNotice} />;
    }
    return (
      <main className="grid min-h-dvh place-content-center gap-4 text-center text-[var(--ng-text)]">
        {session.sessionError ? (
          <>
            <p>Could not reach your library. Your session is saved.</p>
            <button className="underline" onClick={() => void session.initSession()}>Retry</button>
            <button onClick={session.handleLogout}>Log out</button>
          </>
        ) : (
          <p role="status">Opening your library...</p>
        )}
      </main>
    );
  }

  return (
    <div
      data-theme={theme}
      className="ng-workspace flex h-screen w-screen overflow-hidden bg-[var(--ng-bg)] text-[var(--ng-text)] antialiased"
    >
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

      {sidebarOpen && !focusMode && (
        <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {!focusMode && (
        <div
          className={`fixed inset-y-0 left-0 z-40 lg:relative transition-all duration-200 ${
            sidebarOpen ? 'w-64 translate-x-0' : 'w-0 -translate-x-full lg:w-0 overflow-hidden'
          }`}
        >
          <Sidebar
            chats={session.chats}
            folders={session.folders}
            activeChatId={lecture.activeChat?.id || null}
            activeNav={activeNav}
            selectedFolderId={selectedFolderId}
            searchQuery={searchQuery}
            user={session.currentUser}
            onSearchChange={setSearchQuery}
            onNavigate={(nav) => {
              lecture.setActiveChat(null);
              setActiveNav(nav);
              if (nav === 'home') setSelectedFolderId(null);
            }}
            onSelectFolder={setSelectedFolderId}
            onCreateFolder={(name) =>
              runAction(async () => {
                const f = await createFolderApi(name);
                session.setFolders((prev) => [...prev, f]);
              }, 'Failed to create folder')
            }
            onSelectChat={(id) => lecture.handleSelectChat(id, 'understand')}
            onNewNotes={handleNewNotes}
            onOpenSettings={() => setIsSettingsOpen(true)}
            onOpenAuth={() => session.showLogin()}
            onToggleSidebar={() => setSidebarOpen(false)}
          />
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        <TopNav
          quota={session.quota}
          onQuotaUpdate={session.setQuota}
          isSidebarOpen={sidebarOpen && !focusMode}
          onToggleSidebar={() => {
            if (focusMode) setFocusMode(false);
            setSidebarOpen(!sidebarOpen);
          }}
          activeChat={lecture.activeChat}
          onNewNotes={handleNewNotes}
          showLeftPanel={showLeftPanel}
          showRightPanel={showRightPanel}
          onToggleLeftPanel={() => {
            setFocusMode(false);
            setShowLeftPanel(!showLeftPanel);
          }}
          onToggleRightPanel={() => {
            setFocusMode(false);
            setShowRightPanel(focusMode || !showRightPanel);
          }}
          focusMode={focusMode}
          onToggleFocusMode={() => setFocusMode(!focusMode)}
          theme={theme}
          notesFont={notesFont}
          onToggleTheme={() => toggleTheme()}
          onExportPdf={(opts) =>
            runAction(async () => {
              if (!lecture.activeChat) return;
              const safeTitle = getChatTitle(lecture.activeChat).replace(/[^a-zA-Z0-9_-]/g, '_');
              await downloadLecturePdf(lecture.activeChat.id, `${safeTitle}_${opts.mode}.pdf`, {
                theme: opts.theme,
                style: opts.style,
                mode: opts.mode,
                chapterId: opts.chapterOnly ? lecture.activeChapterId : undefined,
              });
            }, 'Failed to export PDF')
          }
          user={session.currentUser}
          onOpenAuth={() => session.showLogin()}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onLogout={session.handleLogout}
        />

        {!jobs.activeJob && !lecture.activeChat && jobs.interrupted.length > 0 && (
          <div className="max-h-24 overflow-auto text-sm p-2">
            {jobs.interrupted.map((job) => (
              <button
                key={job.id}
                className="block underline truncate max-w-full"
                onClick={() => jobs.attachJobStream(job)}
              >
                Review unfinished lecture • {job.metadata?.title || job.source_input}
              </button>
            ))}
          </div>
        )}
        {session.sessionError && (
          <div role="alert" className="p-3 text-center">
            Could not load your workspace. Your session is saved.{' '}
            <button className="underline" onClick={() => void session.initSession()}>Retry</button>
          </div>
        )}
        {errorMessage && (
          <div className="mx-4 mt-3 px-4 py-2.5 rounded-xl border border-red-500/35 bg-red-500/10 text-red-700 dark:text-red-300 text-xs flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="truncate">{errorMessage}</span>
            </div>
            <button onClick={() => setErrorMessage(null)} className="p-1 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <main className="flex-1 overflow-hidden">
          {lecture.isLoadingDetail ? (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--ng-accent)]" />
            </div>
          ) : jobs.activeJob && !lecture.activeChat ? (
            <div className="h-full overflow-y-auto">
              <GenerationProgress
                job={jobs.activeJob}
                theme={theme}
                onResume={jobs.handleResumeJob}
                onCancel={jobs.handleCancelJob}
                onBackHome={() => {
                  jobs.detachStream();
                  setActiveNav('home');
                }}
              />
            </div>
          ) : lecture.activeChat ? (
            <div className="h-full flex overflow-hidden relative">
              {!focusMode && showLeftPanel && lecture.chapters.length > 0 && (
                <>
                  <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setShowLeftPanel(false)} />
                  <div className="fixed inset-y-14 left-0 z-40 w-64 lg:static lg:z-auto shrink-0 h-[calc(100vh-3.5rem)] lg:h-full overflow-hidden shadow-xl lg:shadow-none">
                    <ChapterNavigation
                      key={lecture.activeChat.id}
                      chapters={lecture.chapters}
                      activeChapterId={lecture.activeChapterId}
                      understoodChapters={lecture.activeChat.progress?.understood_chapters || []}
                      onSelectChapter={(cid) => {
                        lecture.handleSelectChapter(cid);
                        lecture.setCenterTab('understand');
                        window.setTimeout(() => {
                          document.getElementById(`chapter-${cid}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 60);
                      }}
                      onSelectConcept={lecture.handleSelectConcept}
                      onToggleUnderstood={lecture.handleToggleUnderstood}
                      onSeekTimestamp={lecture.handleSeekTimestamp}
                    />
                  </div>
                </>
              )}

              <div className="flex-1 min-w-0 h-full overflow-hidden">
                <NotesViewer
                  rebuilding={jobs.isSubmittingJob}
                  onRebuild={chat => jobs.handleStartYouTube({
                    url: chat.structured_notes?.source.url || chat.video_url,
                    style: chat.note_style, language: chat.language, timeline_mode: 'full',
                    folder_id: chat.folder_id || undefined,
                  })}
                  key={lecture.activeChat.id}
                  chat={lecture.activeChat}
                  theme={theme}
                  notesFont={notesFont}
                  activeTab={lecture.centerTab}
                  onChangeTab={lecture.setCenterTab}
                  activeChapterId={lecture.activeChapterId}
                  onSelectChapter={lecture.handleSelectChapter}
                  onSeekTimestamp={lecture.handleSeekTimestamp}
                  onFlow={lecture.handleGenerateFlow}
                  onDiagramChange={lecture.handleSaveDiagram}
                  onBookmarkConcept={lecture.handleBookmarkConcept}
                  onSubmitPracticeAttempt={lecture.handleSubmitPracticeAttempt}
                  onToggleUnderstood={lecture.handleToggleUnderstood}
                  understoodChapters={lecture.activeChat.progress?.understood_chapters || []}
                  bookmarkedConceptIds={lecture.bookmarkedConceptIds}
                />
              </div>

              {!focusMode && showRightPanel && (
                <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setShowRightPanel(false)} />
              )}
              <div id="study-companion" hidden={focusMode || !showRightPanel}
                className="fixed top-14 bottom-0 right-0 z-40 w-full max-w-sm md:static md:z-auto md:w-80 xl:w-96 shrink-0 md:h-full overflow-hidden shadow-xl md:shadow-none">
                <StudyCompanion
                  visible={!focusMode && showRightPanel}
                  onClose={() => {
                    setShowRightPanel(false);
                    document.getElementById('toggle-tutor')?.focus();
                  }}
                  key={lecture.activeChat.id}
                  theme={theme}
                  chat={lecture.activeChat}
                  activeChapter={lecture.activeChapter}
                  seekToSeconds={lecture.seekSeconds}
                  seekTrigger={lecture.seekTrigger}
                  onSendMessage={lecture.handleSendChatMessage}
                  isSendingChat={lecture.sendingChatId === lecture.activeChat.id}
                  onSavePersonalNote={lecture.handleSavePersonalNote}
                  onDeleteBookmark={lecture.handleDeleteBookmarkFromChat}
                  onSeekTimestamp={lecture.handleSeekTimestamp}
                />
              </div>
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
                      prev.map((c) => (c.id === id ? { ...c, folder_id: updated.folder_id, subject: updated.subject } : c))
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
                      prev.map((f) => (f.id === id ? { ...f, name: updated.name, subject: updated.subject } : f))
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
