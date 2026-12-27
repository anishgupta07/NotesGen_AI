import { Dispatch, SetStateAction, useEffect, useMemo, useRef, useState } from 'react';
import {
  createBookmarkApi,
  deleteBookmarkApi,
  fetchChatById,
  fetchQuota,
  generateFlow,
  getToken,
  saveNoteDiagram,
  savePersonalNoteApi,
  savePracticeAttemptApi,
  sendChatMessage,
  updateChatSession,
} from '../api';
import { CenterTab } from '../components/notes/NotesViewer';
import { Bookmark, ChatDetail, ChatMessage, PracticeAttempt, User, UserQuota } from '../types';
import { WebDiagram } from '../utils/webDiagrams';

function errorMessageOf(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

interface Options {
  currentUser: User | null;
  showLogin: (notice?: string) => void;
  setErrorMessage: (msg: string | null) => void;
  setQuota: (q: UserQuota) => void;
  setBookmarks: Dispatch<SetStateAction<Bookmark[]>>;
  setPracticeHistory: Dispatch<SetStateAction<PracticeAttempt[]>>;
  onChatProgressUpdated: (chatId: string, progress: ChatDetail['progress']) => void;
  onEnsureRightPanelVisible: () => void;
}

export function useActiveLecture({
  currentUser,
  showLogin,
  setErrorMessage,
  setQuota,
  setBookmarks,
  setPracticeHistory,
  onChatProgressUpdated,
  onEnsureRightPanelVisible,
}: Options) {
  const [activeChat, setActiveChat] = useState<ChatDetail | null>(null);
  const [centerTab, setCenterTab] = useState<CenterTab>('understand');
  const [activeChapterId, setActiveChapterId] = useState('');
  const [seekSeconds, setSeekSeconds] = useState<number | null>(null);
  const [seekTrigger, setSeekTrigger] = useState(0);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  const chatRequest = useRef<AbortController | null>(null);
  const selectRequest = useRef<AbortController | null>(null);
  const selectSeq = useRef(0);
  const scrollTimer = useRef<number | undefined>(undefined);
  const [sendingChatId, setSendingChatId] = useState<string | null>(null);

  useEffect(() => () => {
    chatRequest.current?.abort();
    chatRequest.current = null;
    setSendingChatId(null);
  }, [activeChat?.id]);

  useEffect(() => () => {
    selectRequest.current?.abort();
    window.clearTimeout(scrollTimer.current);
  }, []);

  const handleSelectChat = async (chatId: string, initialTab: CenterTab = 'understand') => {
    const seq = ++selectSeq.current;
    selectRequest.current?.abort();
    const controller = new AbortController();
    selectRequest.current = controller;
    try {
      setIsLoadingDetail(true);
      setErrorMessage(null);
      const token = getToken();
      const detail = await fetchChatById(chatId, controller.signal);
      if (seq !== selectSeq.current || getToken() !== token) return;
      setActiveChat(detail);
      setCenterTab(initialTab);
      setActiveChapterId(detail.last_chapter_id || detail.structured_notes?.chapters?.[0]?.id || '');
      setSeekSeconds(null);
    } catch (err: unknown) {
      if (controller.signal.aborted || seq !== selectSeq.current) return;
      setErrorMessage(errorMessageOf(err, 'Failed to load lecture'));
    } finally {
      if (seq === selectSeq.current) setIsLoadingDetail(false);
    }
  };

  const handleSeekTimestamp = (seconds: number) => {
    setSeekSeconds(seconds);
    setSeekTrigger((n) => n + 1);
    onEnsureRightPanelVisible();
  };

  const handleSelectChapter = (chapterId: string) => {
    if (chapterId === activeChapterId) return;
    setActiveChapterId(chapterId);
    if (activeChat) {
      updateChatSession(activeChat.id, { last_chapter_id: chapterId }).catch(() => {});
    }
  };

  const handleSelectConcept = (chapterId: string, conceptId: string) => {
    handleSelectChapter(chapterId);
    setCenterTab('understand');
    window.clearTimeout(scrollTimer.current);
    scrollTimer.current = window.setTimeout(() => {
      document.getElementById(`concept-${conceptId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleToggleUnderstood = async (chapterId: string) => {
    if (!activeChat) return;
    const chatId = activeChat.id;
    const current = activeChat.progress?.understood_chapters || [];
    const next = current.includes(chapterId)
      ? current.filter((id) => id !== chapterId)
      : [...current, chapterId];
    try {
      const updated = await updateChatSession(chatId, { progress: { understood_chapters: next } });
      setActiveChat((prev) => (prev?.id === chatId ? updated : prev));
      onChatProgressUpdated(updated.id, updated.progress);
    } catch (err: unknown) {
      setErrorMessage(errorMessageOf(err, 'Failed to update progress'));
    }
  };

  const handleSendChatMessage = async (
    question: string,
    options?: { imageBase64?: string; chapterTitle?: string }
  ) => {
    if (!currentUser) {
      showLogin();
      return;
    }
    if (!activeChat || chatRequest.current) return;
    const chatId = activeChat.id;
    const controller = new AbortController();
    chatRequest.current = controller;
    setSendingChatId(chatId);

    const displayContent = options?.imageBase64 ? `[Sketch attached]\n${question}` : question;
    const tempMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      chat_id: chatId,
      role: 'user',
      content: displayContent,
      created_at: new Date().toISOString(),
    };
    setActiveChat((prev) => (prev?.id === chatId ? { ...prev, messages: [...prev.messages, tempMsg] } : prev));

    const replyId = `draft-${tempMsg.id}`;
    let answer = '';
    try {
      const res = await sendChatMessage(
        chatId,
        question,
        (delta) => {
          answer += delta;
          const draft: ChatMessage = { ...tempMsg, id: replyId, role: 'assistant', content: answer };
          setActiveChat((prev) =>
            prev?.id === chatId
              ? { ...prev, messages: [...prev.messages.filter((m) => m.id !== replyId), draft] }
              : prev
          );
        },
        controller.signal,
        options
      );
      if (controller.signal.aborted) return;
      setActiveChat((prev) =>
        prev?.id === chatId
          ? {
              ...prev,
              messages: [
                ...prev.messages.filter(
                  (m) => ![tempMsg.id, replyId, res.user_message.id, res.assistant_message.id].includes(m.id)
                ),
                res.user_message,
                res.assistant_message,
              ],
            }
          : prev
      );
      fetchQuota().then(setQuota).catch(() => {});
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      setErrorMessage(errorMessageOf(err, 'Failed to send question'));
      setActiveChat((prev) =>
        prev?.id === chatId
          ? { ...prev, messages: prev.messages.filter((m) => m.id !== tempMsg.id && m.id !== replyId) }
          : prev
      );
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
    const chatId = activeChat.id;
    const existing = (activeChat.bookmarks || []).find(
      (b) => b.concept_id && b.concept_id === payload.concept_id
    );
    try {
      if (existing) {
        await deleteBookmarkApi(existing.id);
        setActiveChat((prev) =>
          prev?.id === chatId ? { ...prev, bookmarks: (prev.bookmarks || []).filter((b) => b.id !== existing.id) } : prev
        );
        setBookmarks((prev) => prev.filter((b) => b.id !== existing.id));
      } else {
        const created = await createBookmarkApi({ chat_id: chatId, ...payload });
        setActiveChat((prev) =>
          prev?.id === chatId ? { ...prev, bookmarks: [created, ...(prev.bookmarks || [])] } : prev
        );
        setBookmarks((prev) => [{ ...created, chat_title: activeChat.title }, ...prev]);
      }
    } catch (err: unknown) {
      setErrorMessage(errorMessageOf(err, 'Failed to update bookmark'));
    }
  };

  const handleDeleteBookmarkFromChat = async (bmId: string) => {
    if (!activeChat) return;
    const chatId = activeChat.id;
    try {
      await deleteBookmarkApi(bmId);
      setActiveChat((prev) =>
        prev?.id === chatId ? { ...prev, bookmarks: (prev.bookmarks || []).filter((b) => b.id !== bmId) } : prev
      );
      setBookmarks((prev) => prev.filter((b) => b.id !== bmId));
    } catch (err: unknown) {
      setErrorMessage(errorMessageOf(err, 'Failed to delete bookmark'));
    }
  };

  const handleGenerateFlow = async (conceptId: string, index?: number) => {
    if (!activeChat) return;
    const chatId = activeChat.id;
    const blocks = await generateFlow(chatId, conceptId, index);
    setActiveChat((prev) => {
      if (prev?.id !== chatId || !prev.structured_notes) return prev;
      const doc = prev.structured_notes;
      const chapters = doc.chapters.map((ch) => ({
        ...ch,
        concepts: ch.concepts.map((c) => (c.id === conceptId ? { ...c, blocks } : c)),
      }));
      return { ...prev, structured_notes: { ...doc, chapters } };
    });
  };

  const handleSaveDiagram = async (conceptId: string, diagram: WebDiagram | null) => {
    if (!activeChat) return;
    const chatId = activeChat.id;
    await saveNoteDiagram(chatId, conceptId, diagram);
    setActiveChat((prev) => {
      if (prev?.id !== chatId) return prev;
      const diagrams = { ...prev.diagrams };
      if (diagram) diagrams[conceptId] = diagram;
      else delete diagrams[conceptId];
      return { ...prev, diagrams };
    });
  };

  const handleSavePersonalNote = async (chapterId: string, content: string) => {
    if (!activeChat) return;
    const chatId = activeChat.id;
    try {
      const saved = await savePersonalNoteApi(chatId, chapterId, content);
      setActiveChat((prev) => {
        if (prev?.id !== chatId) return prev;
        const others = (prev.personal_notes || []).filter((n) => n.chapter_id !== chapterId);
        return { ...prev, personal_notes: [saved, ...others] };
      });
    } catch (err: unknown) {
      setErrorMessage(errorMessageOf(err, 'Failed to save personal note'));
      throw err;
    }
  };

  const handleSubmitPracticeAttempt = async (payload: Parameters<typeof savePracticeAttemptApi>[1]) => {
    if (!activeChat) return;
    const chatId = activeChat.id;
    try {
      const attempt = await savePracticeAttemptApi(chatId, payload);
      setActiveChat((prev) =>
        prev?.id === chatId ? { ...prev, practice_attempts: [attempt, ...(prev.practice_attempts || [])] } : prev
      );
      setPracticeHistory((prev) => [{ ...attempt, chat_title: activeChat.title }, ...prev]);
    } catch (err: unknown) {
      setErrorMessage(errorMessageOf(err, 'Failed to save practice attempt'));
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

  return {
    activeChat,
    setActiveChat,
    chapters,
    activeChapter,
    centerTab,
    setCenterTab,
    activeChapterId,
    seekSeconds,
    seekTrigger,
    isLoadingDetail,
    sendingChatId,
    bookmarkedConceptIds,
    handleSelectChat,
    handleSeekTimestamp,
    handleSelectChapter,
    handleSelectConcept,
    handleToggleUnderstood,
    handleSendChatMessage,
    handleBookmarkConcept,
    handleDeleteBookmarkFromChat,
    handleGenerateFlow,
    handleSaveDiagram,
    handleSavePersonalNote,
    handleSubmitPracticeAttempt,
  };
}
