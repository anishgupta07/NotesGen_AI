import { useEffect, useRef, useState } from 'react';
import {
  InvalidSession,
  fetchBookmarks,
  fetchChats,
  fetchCurrentUser,
  fetchFolders,
  fetchPracticeHistory,
  fetchQuota,
  fetchUserJobs,
  getToken,
  removeToken,
} from '../api';
import { Bookmark, ChatSummary, Folder, GenerationJob, PracticeAttempt, User, UserQuota } from '../types';

interface Options {
  onApplyPreferences: (user: User) => void;
  onJobsLoaded: (jobs: GenerationJob[]) => void;
  onResetWorkspace: () => void;
}

export function useWorkspaceSession({ onApplyPreferences, onJobsLoaded, onResetWorkspace }: Options) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [quota, setQuota] = useState<UserQuota | null>(null);
  const [authPage, setAuthPage] = useState<'login' | 'signup' | null>(null);
  const [authNotice, setAuthNotice] = useState('');
  const [sessionError, setSessionError] = useState(false);

  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [practiceHistory, setPracticeHistory] = useState<PracticeAttempt[]>([]);

  const sessionAttempt = useRef(0);
  const callbacksRef = useRef({ onApplyPreferences, onJobsLoaded, onResetWorkspace });
  useEffect(() => {
    callbacksRef.current = { onApplyPreferences, onJobsLoaded, onResetWorkspace };
  });

  const showLogin = (notice = '') => {
    window.history.replaceState(null, '', '/login');
    setAuthNotice(notice);
    setAuthPage('login');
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

  const initSession = async (knownUser?: User) => {
    const attempt = ++sessionAttempt.current;
    setSessionError(false);
    const token = getToken();
    if (!knownUser && window.location.pathname === '/reset-password') {
      setAuthPage('login');
      return;
    }
    if (!token) {
      if (window.location.pathname === '/signup') setAuthPage('signup');
      else showLogin();
      return;
    }

    try {
      const user = knownUser || (await fetchCurrentUser());
      if (attempt !== sessionAttempt.current || getToken() !== token) return;
      if (['/login', '/signup'].includes(window.location.pathname)) window.history.replaceState(null, '', '/');
      setAuthPage(null);
      setCurrentUser(user);
      callbacksRef.current.onApplyPreferences(user);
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
      const [_, jobs] = await Promise.all([refreshWorkspaceData(), fetchUserJobs()]);
      void _;
      if (attempt === sessionAttempt.current && getToken() === token) {
        callbacksRef.current.onJobsLoaded(jobs);
      }
    } catch (err) {
      if (attempt !== sessionAttempt.current || getToken() !== token) return;
      if (err instanceof InvalidSession) {
        removeToken();
        setCurrentUser(null);
        showLogin(err.message);
      } else {
        setSessionError(true);
      }
    }
  };

  useEffect(() => {
    void initSession();
    const syncAccount = (event: StorageEvent) => {
      if (event.key === 'notesgen_token' && event.oldValue !== event.newValue) window.location.reload();
    };
    window.addEventListener('storage', syncAccount);
    return () => {
      window.removeEventListener('storage', syncAccount);
      sessionAttempt.current++;
    };
  }, []);

  const handleAuthSuccess = async (user: User) => {
    window.history.replaceState(null, '', '/');
    await initSession(user);
  };

  const handleLogout = () => {
    sessionAttempt.current++;
    setSessionError(false);
    setQuota(null);
    setChats([]);
    setFolders([]);
    setBookmarks([]);
    setPracticeHistory([]);
    removeToken();
    setCurrentUser(null);
    callbacksRef.current.onResetWorkspace();
    showLogin();
  };

  return {
    currentUser,
    quota,
    setQuota,
    authPage,
    authNotice,
    sessionError,
    setSessionError,
    chats,
    setChats,
    folders,
    setFolders,
    bookmarks,
    setBookmarks,
    practiceHistory,
    setPracticeHistory,
    showLogin,
    initSession,
    refreshWorkspaceData,
    handleAuthSuccess,
    handleLogout,
  };
}
