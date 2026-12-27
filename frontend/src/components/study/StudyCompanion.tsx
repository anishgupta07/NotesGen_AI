import React, { useEffect, useRef, useState } from 'react';
import { Check, Clock, Sparkles, Trash2, X } from 'lucide-react';
import { Bookmark as BookmarkType, Chapter, ChatDetail } from '../../types';
import { getChatTitle } from '../../utils/chatTitle';
import { formatSeconds } from '../../utils/formatTime';
import { TutorChat } from './TutorChat';

export type CompanionTab = 'ask' | 'notes' | 'saved';

interface StudyCompanionProps {
  visible: boolean;
  activeTab: CompanionTab;
  onChangeTab: (tab: CompanionTab) => void;
  onClose: () => void;
  theme: 'light' | 'dark';
  chat: ChatDetail;
  activeChapter?: Chapter;
  currentSeconds: number;
  prefillPrompt?: string;
  attachedSketch?: { dataUrl: string; label: string } | null;
  onClearSketch?: () => void;
  onSendMessage: (question: string, options?: { imageBase64?: string; chapterTitle?: string }) => Promise<void>;
  isSendingChat: boolean;
  onSavePersonalNote: (chapterId: string, content: string) => Promise<void>;
  onDeleteBookmark: (bookmarkId: string) => Promise<void>;
  onSeekTimestamp: (seconds: number) => void;
  onJumpToChapter: (chapterId: string) => void;
}

export const StudyCompanion: React.FC<StudyCompanionProps> = ({
  chat,
  visible,
  activeTab,
  onChangeTab,
  onClose,
  theme,
  activeChapter,
  currentSeconds,
  prefillPrompt,
  attachedSketch,
  onClearSketch,
  onSendMessage,
  isSendingChat,
  onSavePersonalNote,
  onDeleteBookmark,
  onSeekTimestamp,
  onJumpToChapter,
}) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  const chapterKey = activeChapter?.id || 'general';
  const existingNote = (chat.personal_notes || []).find((n) => n.chapter_id === chapterKey)?.content || '';
  const [noteDraft, setNoteDraft] = useState(existingNote);
  const [savedNotice, setSavedNotice] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const noticeTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (visible && activeTab !== 'ask') {
      closeRef.current?.focus({ preventScroll: true });
    }
  }, [visible, activeTab]);

  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);

  useEffect(() => {
    setNoteDraft(existingNote);
  }, [existingNote, chapterKey]);

  const handleSaveNote = async (appendTimestamp = false) => {
    if (savingNote) return;
    const stamp = `[${formatSeconds(currentSeconds)}] `;
    const nextContent = appendTimestamp && noteDraft.trim() && !noteDraft.trim().startsWith('[')
      ? `${stamp}${noteDraft.trim()}`
      : noteDraft;
    setSavingNote(true);
    try {
      await onSavePersonalNote(chapterKey, nextContent);
      setNoteDraft(nextContent);
      setSavedNotice(true);
      window.clearTimeout(noticeTimer.current);
      noticeTimer.current = window.setTimeout(() => setSavedNotice(false), 1600);
    } catch {
      // Surfaced via global error banner
    } finally {
      setSavingNote(false);
    }
  };

  const bookmarks: BookmarkType[] = chat.bookmarks || [];

  return (
    <>
      {visible && (
        <div
          className="print:hidden fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        id="study-companion"
        aria-label="Study Companion"
        aria-hidden={!visible}
        className={`print:hidden drawer-panel fixed inset-y-0 right-0 z-50 w-full sm:max-w-[400px] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] glass-panel border-l hairline shadow-2xl flex flex-col text-[var(--text-primary)] ${
          visible ? 'is-open' : 'pointer-events-none'
        }`}
      >
        {/* Drawer Header */}
        <div className="px-4 py-3.5 border-b hairline flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="font-display text-sm font-bold">Study Companion</h2>
          </div>
          <button
            type="button"
            ref={closeRef}
            onClick={onClose}
            aria-label="Close study companion"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Strictly 3-Tab Equal-Width Segmented Pill Bar */}
        <div className="px-4 pt-3 pb-2 shrink-0">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl border hairline bg-[var(--bg-subtle)] text-[11px] font-medium">
            <button
              type="button"
              aria-pressed={activeTab === 'ask'}
              onClick={() => onChangeTab('ask')}
              className={`py-1.5 rounded-lg transition cursor-pointer ${
                activeTab === 'ask'
                  ? 'bg-indigo-500 text-white shadow-sm'
                  : 'text-[var(--text-body)] hover:text-[var(--text-primary)]'
              }`}
            >
              Ask AI
            </button>
            <button
              type="button"
              aria-pressed={activeTab === 'notes'}
              onClick={() => onChangeTab('notes')}
              className={`py-1.5 rounded-lg transition cursor-pointer ${
                activeTab === 'notes'
                  ? 'bg-indigo-500 text-white shadow-sm'
                  : 'text-[var(--text-body)] hover:text-[var(--text-primary)]'
              }`}
            >
              Notes
            </button>
            <button
              type="button"
              aria-pressed={activeTab === 'saved'}
              onClick={() => onChangeTab('saved')}
              className={`py-1.5 rounded-lg transition cursor-pointer ${
                activeTab === 'saved'
                  ? 'bg-indigo-500 text-white shadow-sm'
                  : 'text-[var(--text-body)] hover:text-[var(--text-primary)]'
              }`}
            >
              Saved ({bookmarks.length})
            </button>
          </div>
        </div>

        {/* Drawer Tab Body */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {activeTab === 'ask' && (
            <TutorChat
              theme={theme}
              videoTitle={getChatTitle(chat)}
              messages={chat.messages}
              onSendMessage={onSendMessage}
              isSending={isSendingChat}
              language={chat.language}
              prefillPrompt={prefillPrompt}
              autoFocus={visible}
              attachedSketch={attachedSketch}
              onClearSketch={onClearSketch}
              onSaveFeedbackToNotes={async (text) => {
                const next = noteDraft.trim() ? `${noteDraft.trim()}\n\n--- AI Sketch Critique ---\n${text}` : text;
                setNoteDraft(next);
                await onSavePersonalNote(chapterKey, next);
                setSavedNotice(true);
                window.clearTimeout(noticeTimer.current);
                noticeTimer.current = window.setTimeout(() => setSavedNotice(false), 1800);
              }}
            />
          )}

          {activeTab === 'notes' && (
            <div className="flex-1 flex flex-col overflow-hidden p-4 gap-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)] truncate">
                  {activeChapter ? activeChapter.title : 'Lecture Notes'}
                </span>
                {savedNotice && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--emerald)] shrink-0">
                    <Check className="w-3 h-3" />
                    Saved
                  </span>
                )}
              </div>
              <textarea
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Write a quick note, insight, or interview takeaway..."
                className="flex-1 w-full resize-none rounded-xl border hairline bg-[var(--bg-subtle)] p-3 text-xs leading-relaxed outline-none focus:border-indigo-500 text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
              <button
                type="button"
                disabled={savingNote}
                onClick={() => handleSaveNote(true)}
                className="w-full py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer"
              >
                {savingNote ? 'Saving...' : (
                  <>Save Note <span className="font-mono opacity-80">({formatSeconds(currentSeconds)})</span></>
                )}
              </button>
            </div>
          )}

          {activeTab === 'saved' && (
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 text-xs">
              {bookmarks.length === 0 ? (
                <div className="text-xs text-[var(--text-muted)] text-center py-8">
                  Bookmark any concept in Understand to save it here.
                </div>
              ) : (
                bookmarks.map((bm) => (
                  <div
                    key={bm.id}
                    className="p-3 rounded-xl border hairline bg-[var(--bg-subtle)] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      {typeof bm.timestamp_sec === 'number' ? (
                        <button
                          type="button"
                          onClick={() => onSeekTimestamp(bm.timestamp_sec!)}
                          className="font-mono text-[10px] px-2 py-0.5 rounded bg-emerald-500/12 text-[var(--emerald)] inline-flex items-center gap-1 hover:bg-emerald-500/20 cursor-pointer"
                        >
                          <Clock className="w-3 h-3" />
                          {formatSeconds(bm.timestamp_sec)}
                        </button>
                      ) : (
                        <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-emerald-500/12 text-[var(--emerald)]">
                          Saved
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteBookmark(bm.id)}
                        aria-label="Remove bookmark"
                        title="Remove"
                        className="p-1 text-[var(--text-muted)] hover:text-rose-400 transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="font-semibold text-[var(--text-primary)]">{bm.title}</div>
                    {bm.chapter_id && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onJumpToChapter(bm.chapter_id!);
                        }}
                        className="text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        Jump to chapter &rarr;
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
