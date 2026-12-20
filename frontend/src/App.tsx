import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';
import {
  cancelJob,
  resumeJob,
  createBookmarkApi,
  createFolderApi,
  deleteBookmarkApi,
  deleteChatSession,
  deleteFolderApi,
  discoverPlaylist,
  downloadLecturePdf,
  fetchBookmarks,
  fetchChatById,
  fetchChats,
  fetchCurrentUser,
  InvalidSession,
  fetchFolders,
  fetchPracticeHistory,
  fetchQuota,
  fetchUserJobs,
  getToken,
  removeToken,
  renameFolderApi,
  savePersonalNoteApi,
  savePracticeAttemptApi,
  sendChatMessage,
  generateFlow,
  saveNoteDiagram,
  startPlaylistQueue,
  startUploadJob,
  startYouTubeJob,
  subscribeToJobProgress,
  updateChatSession,
  updateUserPreferences,
} from './api';
import { LoginPage, SignupPage } from './components/AuthPages';
import { ChapterNavigation } from './components/ChapterNavigation';
import { GenerationProgress } from './components/GenerationProgress';
import { HeroInput } from './components/HeroInput';
import { LibraryView } from './components/LibraryView';
import { CenterTab, NotesViewer } from './components/NotesViewer';
import { Sidebar, SidebarNavKey } from './components/Sidebar';
import { StudyCompanion } from './components/StudyCompanion';
import { ThemeSettings } from './components/ThemeSettings';
import { TopNav } from './components/TopNav';
import {
  Bookmark,
  ChatDetail,
  ChatMessage,
  ChatSummary,
  Folder,
  GenerationJob,
  LanguageMode,
  NotesFontMode,
  PracticeAttempt,
  StudyStyleMode,
  ThemeMode,
  User,
  UserQuota,
} from './types';
import { getChatTitle } from './utils/chatTitle';

export const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [quota, setQuota] = useState<UserQuota | null>(null);
  const [authPage, setAuthPage] = useState<'login' | 'signup' | null>(null);
  const [authNotice, setAuthNotice] = useState('');
  const showLogin = (notice = '') => {
    window.history.replaceState(null, '', '/login');
    setAuthNotice(notice);
    setAuthPage('login');
  };
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('notesgen_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [notesFont, setNotesFont] = useState<NotesFontMode>(() => {
    const saved = localStorage.getItem('notesgen_font');
    return saved === 'handwritten' ? 'handwritten' : 'standard';
  });

  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [practiceHistory, setPracticeHistory] = useState<PracticeAttempt[]>([]);

  const [activeNav, setActiveNav] = useState<SidebarNavKey>('home');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [activeChat, setActiveChat] = useState<ChatDetail | null>(null);
  const [centerTab, setCenterTab] = useState<CenterTab>('understand');
  const [activeChapterId, setActiveChapterId] = useState<string>('');
  const [seekSeconds, setSeekSeconds] = useState<number | null>(null);
  const [seekTrigger, setSeekTrigger] = useState(0);

  const [activeJob, setActiveJob] = useState<GenerationJob | null>(null);
  const [interrupted, setInterrupted] = useState<GenerationJob[]>([]);
  const [sessionError, setSessionError] = useState(false);
  const sessionAttempt = useRef(0);
  const unsubJobRef = useRef<(() => void) | null>(null);

  const [isSubmittingJob, setIsSubmittingJob] = useState(false);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const chatRequest = useRef<AbortController | null>(null);
  const [sendingChatId, setSendingChatId] = useState<string | null>(null);
  useEffect(() => () => {
    chatRequest.current?.abort();
    chatRequest.current = null;
    setSendingChatId(null);
  }, [activeChat?.id]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [showLeftPanel, setShowLeftPanel] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [focusMode, setFocusMode] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('notesgen_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('notesgen_font', notesFont);
  }, [notesFont]);

  useEffect(() => {
    initSession();
    const syncAccount = (event: StorageEvent) => {
      if (event.key === 'notesgen_token' && event.oldValue !== event.newValue) window.location.reload();
    };
    window.addEventListener('storage', syncAccount);
    return () => {
      window.removeEventListener('storage', syncAccount);
      sessionAttempt.current++;
      unsubJobRef.current?.();
    };
  }, []);

  const initSession = async () => {
    const attempt = ++sessionAttempt.current;
    setSessionError(false);
    const token = getToken();
    if (!token) {
      if (window.location.pathname === '/signup') setAuthPage('signup');
      else showLogin();
      return;
    }
    try {
      const user = await fetchCurrentUser();
      if (attempt !== sessionAttempt.current || getToken() !== token) return;
      if (['/login', '/signup'].includes(window.location.pathname)) window.history.replaceState(null, '', '/');
      setAuthPage(null);
      setCurrentUser(user);
      if (user.theme_preference) setTheme(user.theme_preference);
      if (user.notes_font_preference) setNotesFont(user.notes_font_preference);
      if (user.quota) setQuota(user.quota);
    } catch (err) {
      if (attempt !== sessionAttempt.current || getToken() !== token) return;
      if (err instanceof InvalidSession) {
        removeToken();
        setCurrentUser(null);
        showLogin(err.message);
      } else {
        setSessionError(true);
      }
      return;
    }
    try {
      await refreshWorkspaceData();
      const jobs = await fetchUserJobs();
      const running = jobs.find(j =>
        !['COMPLETED', 'FAILED', 'CANCELLED', 'PARTIALLY_COMPLETED'].includes(j.status));
      if (attempt === sessionAttempt.current) {
        setInterrupted(jobs.filter(j => j.status === 'PARTIALLY_COMPLETED'));
        if (running) attachJobStream(running);
      }
    } catch {
      if (attempt === sessionAttempt.current) setSessionError(true);
    }
  };

  const refreshWorkspaceData = async () => {
    const workspaceToken = getToken();
    const [chatList, folderList, bookmarkList, practiceList, q] = await Promise.all([
      fetchChats(),
      fetchFolders(),
      fetchBookmarks(),
      fetchPracticeHistory(),
      fetchQuota().catch(() => null),
    ]);
    if (workspaceToken !== getToken()) return;
    setChats(chatList);
    setFolders(folderList);
    setBookmarks(bookmarkList);
    setPracticeHistory(practiceList);
    if (q) setQuota(q);
  };

  const attachJobStream = (job: GenerationJob) => {
    const sessionToken = getToken();
    unsubJobRef.current?.();
    setActiveJob(job);
    setActiveChat(null);

    unsubJobRef.current = subscribeToJobProgress(
      job.id,
      async (updated) => {
        if (sessionToken !== getToken()) return;
        setActiveJob(updated);
        if (updated.status === 'PARTIALLY_COMPLETED') {
          setInterrupted(items => [updated, ...items.filter(item => item.id !== updated.id)]);
        }
        if (updated.status === 'COMPLETED' && updated.chat_id) {
          try {
            await refreshWorkspaceData();
            if (getToken() !== sessionToken) return;
            await handleSelectChat(updated.chat_id, 'understand');
            if (getToken() !== sessionToken) return;
            setActiveJob(null);
            const jobs = await fetchUserJobs();
            if (getToken() !== sessionToken) return;
            setInterrupted(jobs.filter(j => j.status === 'PARTIALLY_COMPLETED'));
            const next = jobs.find(j =>
              !['COMPLETED', 'FAILED', 'CANCELLED', 'PARTIALLY_COMPLETED'].includes(j.status));
            if (next) attachJobStream(next);
          } catch {
            if (getToken() === sessionToken) setSessionError(true);
          }
        }
      },
      (err) => {
        setErrorMessage(err.message);
      }
    );
  };

  const handleAuthSuccess = async (user: User) => {
    sessionAttempt.current++;
    setSessionError(false);
    window.history.replaceState(null, '', '/');
    setAuthPage(null);
    setCurrentUser(user);
    if (user.theme_preference) setTheme(user.theme_preference);
    if (user.notes_font_preference) setNotesFont(user.notes_font_preference);
    await initSession();
  };

  const handleLogout = () => {
    sessionAttempt.current++;
    setSessionError(false);
    setInterrupted([]);
    setPracticeHistory([]);
    setQuota(null);
    unsubJobRef.current?.();
    removeToken();
    setCurrentUser(null);
    setChats([]);
    setFolders([]);
    setBookmarks([]);
    setActiveChat(null);
    setActiveJob(null);
    showLogin();
  };

  const handleSelectChat = async (
    chatId: string,
    initialTab: CenterTab = 'understand'
  ) => {
    try {
      setIsLoadingDetail(true);
      setErrorMessage(null);
      const token = getToken();
      const detail = await fetchChatById(chatId);
      if (getToken() !== token) return;
      setActiveChat(detail);
      setCenterTab(initialTab);
      const firstChapterId =
        detail.last_chapter_id ||
        detail.structured_notes?.chapters?.[0]?.id ||
        '';
      setActiveChapterId(firstChapterId);
      setSeekSeconds(null);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to load lecture');
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const handleNewNotes = () => {
    setActiveChat(null);
    setActiveNav('home');
    setErrorMessage(null);
  };

  const handleStartYouTube = async (payload: Parameters<typeof startYouTubeJob>[0]) => {
    if (!currentUser) {
      showLogin();
      return;
    }
    try {
      setIsSubmittingJob(true);
      setErrorMessage(null);
      const job = await startYouTubeJob(payload);
      attachJobStream(job);
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not start note generation');
    } finally {
      setIsSubmittingJob(false);
    }
  };

  const handleStartPlaylistQueue = async (payload: {
    urls: string[];
    language: LanguageMode;
    style: StudyStyleMode;
    subject_hint?: string;
    folder_id?: string;
  }) => {
    if (!currentUser) {
      showLogin();
      return;
    }
    try {
      setIsSubmittingJob(true);
      setErrorMessage(null);
      const res = await startPlaylistQueue(payload);
      if (res.skipped_due_to_quota.length > 0) {
        setErrorMessage(
          `Queued ${res.accepted_urls.length} lecture(s) within today's quota. ${res.skipped_due_to_quota.length} skipped due to daily limit.`
        );
      }
      attachJobStream(res.started_job);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to queue playlist');
    } finally {
      setIsSubmittingJob(false);
    }
  };

  const handleStartUpload = async (
    file: File,
    language: LanguageMode,
    style: StudyStyleMode,
    subjectHint?: string,
    folderId?: string
  ) => {
    if (!currentUser) {
      showLogin();
      return;
    }
    try {
      setIsSubmittingJob(true);
      setErrorMessage(null);
      const job = await startUploadJob(file, language, style, subjectHint, folderId);
      attachJobStream(job);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to upload lecture file');
    } finally {
      setIsSubmittingJob(false);
    }
  };

  const handleSeekTimestamp = (seconds: number) => {
    setSeekSeconds(seconds);
    setSeekTrigger((n) => n + 1);
    if (!showRightPanel && !focusMode) setShowRightPanel(true);
  };

  const handleSelectChapter = async (chapterId: string) => {
    setActiveChapterId(chapterId);
    if (activeChat) {
      updateChatSession(activeChat.id, { last_chapter_id: chapterId }).catch(() => {});
    }
  };

  const handleSelectConcept = (chapterId: string, conceptId: string) => {
    handleSelectChapter(chapterId);
    setCenterTab('understand');
    setTimeout(() => {
      document.getElementById(`concept-${conceptId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleToggleUnderstood = async (chapterId: string) => {
    if (!activeChat) return;
    const current = activeChat.progress?.understood_chapters || [];
    const next = current.includes(chapterId)
      ? current.filter((id) => id !== chapterId)
      : [...current, chapterId];
    const updated = await updateChatSession(activeChat.id, {
      progress: { understood_chapters: next },
    });
    setActiveChat(updated);
    setChats((prev) => prev.map((c) => (c.id === updated.id ? { ...c, progress: updated.progress } : c)));
  };

  const handleSendChatMessage = async (question: string) => {
    if (!currentUser) {
      showLogin();
      return;
    }
    if (!activeChat || chatRequest.current) return;
    const controller = new AbortController();
    chatRequest.current = controller;
    setSendingChatId(activeChat.id);

    const tempMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      chat_id: activeChat.id,
      role: 'user',
      content: question,
      created_at: new Date().toISOString(),
    };
    setActiveChat((prev) => (prev ? { ...prev, messages: [...prev.messages, tempMsg] } : null));

    const replyId = 'draft-' + tempMsg.id;
    let answer = '';
    try {
      const res = await sendChatMessage(activeChat.id, question, delta => {
        answer += delta;
        const draft: ChatMessage = { ...tempMsg, id: replyId, role: 'assistant', content: answer };
        setActiveChat(prev => prev?.id === activeChat.id
          ? { ...prev, messages: [...prev.messages.filter(m => m.id !== replyId), draft] }
          : prev);
      }, controller.signal);
      if (controller.signal.aborted) return;
      setActiveChat(prev => prev?.id === activeChat.id
        ? { ...prev, messages: [
            ...prev.messages.filter(m => ![tempMsg.id, replyId, res.user_message.id, res.assistant_message.id].includes(m.id)),
            res.user_message, res.assistant_message,
          ] }
        : prev);
      fetchQuota().then(setQuota).catch(() => {});
    } catch (err: any) {
      if (controller.signal.aborted) return;
      setErrorMessage(err.message || 'Failed to send question');
      setActiveChat(prev => prev?.id === activeChat.id
        ? { ...prev, messages: prev.messages.filter(m => m.id !== tempMsg.id && m.id !== replyId) }
        : prev);
    } finally {
      if (chatRequest.current === controller) {
        chatRequest.current = null;
        setSendingChatId(null);
      }
    }
  };

  const handleBookmarkConcept = async (payload: {
    chapter_id: string;
    concept_id?: string;
    title: string;
    timestamp_sec?: number;
  }) => {
    if (!activeChat) return;
    const existing = (activeChat.bookmarks || []).find(
      (b) => b.concept_id && b.concept_id === payload.concept_id
    );
    if (existing) {
      await deleteBookmarkApi(existing.id);
      setActiveChat((prev) =>
        prev ? { ...prev, bookmarks: (prev.bookmarks || []).filter((b) => b.id !== existing.id) } : null
      );
    } else {
      const created = await createBookmarkApi({ chat_id: activeChat.id, ...payload });
      setActiveChat((prev) =>
        prev ? { ...prev, bookmarks: [created, ...(prev.bookmarks || [])] } : null
      );
    }
    fetchBookmarks().then(setBookmarks).catch(() => {});
  };

  const handleToggleTheme = async (nextTheme?: ThemeMode) => {
    const target = nextTheme || (theme === 'light' ? 'dark' : 'light');
    setTheme(target);
    if (currentUser) {
      updateUserPreferences({ theme_preference: target }).catch(() => {});
    }
  };

  const handleChangeNotesFont = async (font: NotesFontMode) => {
    setNotesFont(font);
    if (currentUser) {
      updateUserPreferences({ notes_font_preference: font }).catch(() => {});
    }
  };

  const chapters = activeChat?.structured_notes?.chapters || [];
  const activeChapter = chapters.find((c) => c.id === activeChapterId) || chapters[0];
  const bookmarkedConceptIds = useMemo(
    () =>
      new Set(
        (activeChat?.bookmarks || [])
          .map((b) => b.concept_id)
          .filter((id): id is string => Boolean(id))
      ),
    [activeChat?.bookmarks]
  );

  if (!currentUser) {
    if (authPage === 'signup') return <SignupPage onSuccess={handleAuthSuccess} />;
    if (authPage === 'login') return <LoginPage onSuccess={handleAuthSuccess} notice={authNotice} />;
    return (
      <main className="grid min-h-dvh place-content-center gap-4 text-center text-[var(--ng-text)]">
        {sessionError ? <>
          <p>Could not reach your library. Your session is saved.</p>
          <button className="underline" onClick={initSession}>Retry</button>
          <button onClick={handleLogout}>Log out</button>
        </> : <p role="status">Opening your library...</p>}
      </main>
    );
  }

  return (
    <div
      data-theme={theme}
      className="flex h-screen w-screen overflow-hidden bg-[var(--ng-bg)] text-[var(--ng-text)] antialiased"
    >
      <ThemeSettings
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        theme={theme}
        notesFont={notesFont}
        quota={quota}
        onChangeTheme={handleToggleTheme}
        onChangeNotesFont={handleChangeNotesFont}
      />

      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && !focusMode && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* App Sidebar */}
      {!focusMode && (
        <div
          className={`fixed inset-y-0 left-0 z-40 lg:relative transition-all duration-200 ${
            sidebarOpen ? 'w-64 translate-x-0' : 'w-0 -translate-x-full lg:w-0 overflow-hidden'
          }`}
        >
          <Sidebar
            chats={chats}
            folders={folders}
            activeChatId={activeChat?.id || null}
            activeNav={activeNav}
            selectedFolderId={selectedFolderId}
            searchQuery={searchQuery}
            user={currentUser}
            onSearchChange={setSearchQuery}
            onNavigate={(nav) => {
              setActiveChat(null);
              setActiveNav(nav);
              if (nav === 'home') setSelectedFolderId(null);
            }}
            onSelectFolder={setSelectedFolderId}
            onCreateFolder={async (name) => {
              const f = await createFolderApi(name);
              setFolders((prev) => [...prev, f]);
            }}
            onSelectChat={(id) => handleSelectChat(id, 'understand')}
            onNewNotes={handleNewNotes}
            onOpenSettings={() => setIsSettingsOpen(true)}
            onOpenAuth={() => showLogin()}
            onToggleSidebar={() => setSidebarOpen(false)}
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        <TopNav
          isSidebarOpen={sidebarOpen && !focusMode}
          onToggleSidebar={() => {
            if (focusMode) setFocusMode(false);
            setSidebarOpen(!sidebarOpen);
          }}
          activeChat={activeChat}
          onNewNotes={handleNewNotes}
          showLeftPanel={showLeftPanel}
          showRightPanel={showRightPanel}
          onToggleLeftPanel={() => {
            setFocusMode(false);
            setShowLeftPanel(!showLeftPanel);
          }}
          onToggleRightPanel={() => {
            setFocusMode(false);
            setShowRightPanel(!showRightPanel);
          }}
          focusMode={focusMode}
          onToggleFocusMode={() => setFocusMode(!focusMode)}
          theme={theme}
          notesFont={notesFont}
          onToggleTheme={() => handleToggleTheme()}
          onExportPdf={async (opts) => {
            if (!activeChat) return;
            const safeTitle = getChatTitle(activeChat).replace(/[^a-zA-Z0-9_-]/g, '_');
            await downloadLecturePdf(activeChat.id, `${safeTitle}_${opts.mode}.pdf`, {
              theme: opts.theme,
              style: opts.style,
              mode: opts.mode,
              chapterId: opts.chapterOnly ? activeChapterId : undefined,
            });
          }}
          user={currentUser}
          onOpenAuth={() => showLogin()}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onLogout={handleLogout}
        />

        {!activeJob && !activeChat && interrupted.length > 0 && (
          <div className="max-h-24 overflow-auto text-sm p-2">
            {interrupted.map(job => (
              <button key={job.id} className="block underline truncate max-w-full"
                onClick={() => attachJobStream(job)}>
                Review unfinished lecture • {job.metadata?.title || job.source_input}
              </button>
            ))}
          </div>
        )}
        {sessionError && (
          <div role="alert" className="p-3 text-center">
            Could not load your workspace. Your session is saved.{' '}
            <button className="underline" onClick={initSession}>Retry</button>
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
          {isLoadingDetail ? (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--ng-accent)]" />
            </div>
          ) : activeJob && !activeChat ? (
            <div className="h-full overflow-y-auto">
              <GenerationProgress
                job={activeJob}
                theme={theme}
                onResume={async () => {
                  try {
                    const resumed = await resumeJob(activeJob.id);
                    setInterrupted(items => items.filter(item => item.id !== resumed.id));
                    attachJobStream(resumed);
                  } catch (err: any) {
                    setErrorMessage(err.message);
                  }
                }}
                onCancel={async () => {
                  const cancelled = await cancelJob(activeJob.id);
                  setActiveJob(cancelled);
                }}
                onBackHome={() => {
                  unsubJobRef.current?.();
                  setActiveJob(null);
                  setActiveNav('home');
                }}
              />
            </div>
          ) : activeChat ? (
            /* Three-Panel Learning Workspace (Responsive on Mobile, Tablet & Desktop) */
            <div className="h-full flex overflow-hidden relative">
              {/* Left Panel: Chapter Navigation */}
              {!focusMode && showLeftPanel && chapters.length > 0 && (
                <>
                  <div
                    className="fixed inset-0 z-30 bg-black/40 lg:hidden"
                    onClick={() => setShowLeftPanel(false)}
                  />
                  <div className="fixed inset-y-14 left-0 z-40 w-64 lg:static lg:z-auto shrink-0 h-[calc(100vh-3.5rem)] lg:h-full overflow-hidden shadow-xl lg:shadow-none">
                    <ChapterNavigation
                      chapters={chapters}
                      activeChapterId={activeChapterId}
                      understoodChapters={activeChat.progress?.understood_chapters || []}
                      onSelectChapter={(cid) => {
                        handleSelectChapter(cid);
                        document.getElementById(`chapter-${cid}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      onSelectConcept={handleSelectConcept}
                      onToggleUnderstood={handleToggleUnderstood}
                      onSeekTimestamp={handleSeekTimestamp}
                    />
                  </div>
                </>
              )}

              {/* Center Panel: Structured Learning Content */}
              <div className="flex-1 min-w-0 h-full overflow-hidden">
                <NotesViewer
                  chat={activeChat}
                  theme={theme}
                  notesFont={notesFont}
                  activeTab={centerTab}
                  onChangeTab={setCenterTab}
                  activeChapterId={activeChapterId}
                  onSelectChapter={handleSelectChapter}
                  onSeekTimestamp={handleSeekTimestamp}
                  onFlow={async (conceptId, index) => {
                    const blocks = await generateFlow(activeChat.id, conceptId, index);
                    setActiveChat(prev => {
                      if (prev?.id !== activeChat.id || !prev.structured_notes) return prev;
                      const doc = prev.structured_notes;
                      const chapters = doc.chapters.map(ch => ({
                        ...ch, concepts: ch.concepts.map(c => c.id === conceptId ? { ...c, blocks } : c),
                      }));
                      return { ...prev, structured_notes: { ...doc, chapters } };
                    });
                  }}
                  onDiagramChange={async (conceptId, diagram) => {
                    await saveNoteDiagram(activeChat.id, conceptId, diagram);
                    setActiveChat(prev => {
                      if (!prev || prev.id !== activeChat.id) return prev;
                      const diagrams = { ...prev.diagrams };
                      if (diagram) diagrams[conceptId] = diagram;
                      else delete diagrams[conceptId];
                      return { ...prev, diagrams };
                    });
                  }}
                  onBookmarkConcept={handleBookmarkConcept}
                  onSubmitPracticeAttempt={async (payload) => {
                    const attempt = await savePracticeAttemptApi(activeChat.id, payload);
                    setActiveChat((prev) =>
                      prev
                        ? { ...prev, practice_attempts: [attempt, ...(prev.practice_attempts || [])] }
                        : null
                    );
                    fetchPracticeHistory().then(setPracticeHistory).catch(() => {});
                  }}
                  onToggleUnderstood={handleToggleUnderstood}
                  understoodChapters={activeChat.progress?.understood_chapters || []}
                  bookmarkedConceptIds={bookmarkedConceptIds}
                />
              </div>

              {/* Right Panel: Study Companion */}
              {!focusMode && showRightPanel && (
                <>
                  <div
                    className="fixed inset-0 z-30 bg-black/40 md:hidden"
                    onClick={() => setShowRightPanel(false)}
                  />
                  <div className="fixed inset-y-14 right-0 z-40 w-full max-w-sm md:static md:z-auto md:w-80 xl:w-96 shrink-0 h-[calc(100vh-3.5rem)] md:h-full overflow-hidden shadow-xl md:shadow-none">
                    <StudyCompanion
                      theme={theme}
                      chat={activeChat}
                      activeChapter={activeChapter}
                      seekToSeconds={seekSeconds}
                      seekTrigger={seekTrigger}
                      onSendMessage={handleSendChatMessage}
                      isSendingChat={sendingChatId === activeChat.id}
                      onSavePersonalNote={async (chapId, content) => {
                        const saved = await savePersonalNoteApi(activeChat.id, chapId, content);
                        setActiveChat((prev) => {
                          if (!prev) return null;
                          const others = (prev.personal_notes || []).filter((n) => n.chapter_id !== chapId);
                          return { ...prev, personal_notes: [saved, ...others] };
                        });
                      }}
                      onDeleteBookmark={async (bmId) => {
                        await deleteBookmarkApi(bmId);
                        setActiveChat((prev) =>
                          prev ? { ...prev, bookmarks: (prev.bookmarks || []).filter((b) => b.id !== bmId) } : null
                        );
                        fetchBookmarks().then(setBookmarks).catch(() => {});
                      }}
                      onSeekTimestamp={handleSeekTimestamp}
                    />
                  </div>
                </>
              )}
            </div>
          ) : activeNav !== 'home' ? (
            <div className="h-full overflow-y-auto">
              <LibraryView
                mode={activeNav}
                chats={chats}
                folders={folders}
                bookmarks={bookmarks}
                practiceHistory={practiceHistory}
                selectedFolderId={selectedFolderId}
                searchQuery={searchQuery}
                onSelectChat={(id, tab) => handleSelectChat(id, tab || 'understand')}
                onRenameChat={async (id, newTitle) => {
                  const updated = await updateChatSession(id, { title: newTitle });
                  setChats((prev) => prev.map((c) => (c.id === id ? { ...c, title: updated.title } : c)));
                }}
                onChangeChatFolder={async (id, folderId, subject) => {
                  const updated = await updateChatSession(id, { folder_id: folderId, subject });
                  setChats((prev) =>
                    prev.map((c) => (c.id === id ? { ...c, folder_id: updated.folder_id, subject: updated.subject } : c))
                  );
                  fetchFolders().then(setFolders).catch(() => {});
                }}
                onDeleteChat={async (id) => {
                  await deleteChatSession(id);
                  setChats((prev) => prev.filter((c) => c.id !== id));
                }}
                onDeleteBookmark={async (id) => {
                  await deleteBookmarkApi(id);
                  setBookmarks((prev) => prev.filter((b) => b.id !== id));
                }}
                onRenameFolder={async (id, name) => {
                  const updated = await renameFolderApi(id, name);
                  setFolders((prev) => prev.map((f) => (f.id === id ? { ...f, name: updated.name, subject: updated.subject } : f)));
                }}
                onDeleteFolder={async (id) => {
                  await deleteFolderApi(id);
                  setFolders((prev) => prev.filter((f) => f.id !== id));
                  setSelectedFolderId(null);
                }}
                onClearFolderFilter={() => setSelectedFolderId(null)}
              />
            </div>
          ) : (
            <div className="h-full overflow-y-auto">
              <HeroInput
                onStartYouTube={handleStartYouTube}
                onDiscoverPlaylist={discoverPlaylist}
                onStartPlaylistQueue={handleStartPlaylistQueue}
                onStartUpload={handleStartUpload}
                isSubmitting={isSubmittingJob}
                recentChats={chats}
                folders={folders}
                onSelectChat={(id) => handleSelectChat(id, 'understand')}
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
