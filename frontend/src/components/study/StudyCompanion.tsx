import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Clock,
  MessageSquare,
  NotebookPen,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Bookmark as BookmarkType, Chapter, ChatDetail } from '../../types';
import { formatSeconds } from '../../utils/formatTime';
import { ChatBox } from './ChatBox';

interface StudyCompanionProps {
  visible: boolean;
  onClose: () => void;
  theme: 'light' | 'dark';
  chat: ChatDetail;
  activeChapter?: Chapter;
  seekToSeconds: number | null;
  seekTrigger: number;
  onSendMessage: (question: string) => Promise<void>;
  isSendingChat: boolean;
  onSavePersonalNote: (chapterId: string, content: string) => Promise<void>;
  onDeleteBookmark: (bookmarkId: string) => Promise<void>;
  onSeekTimestamp: (seconds: number) => void;
}

type CompanionTab = 'tutor' | 'notes' | 'bookmarks' | 'takeaways';

export const StudyCompanion: React.FC<StudyCompanionProps> = ({
  chat,
  visible,
  onClose,
  theme,
  activeChapter,
  seekToSeconds,
  seekTrigger,
  onSendMessage,
  isSendingChat,
  onSavePersonalNote,
  onDeleteBookmark,
  onSeekTimestamp,
}) => {
  const [tab, setTab] = useState<CompanionTab>('tutor');
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (visible) closeRef.current?.focus({ preventScroll: true });
  }, [visible]);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const chapterKey = activeChapter?.id || 'general';
  const existingNote = (chat.personal_notes || []).find((n) => n.chapter_id === chapterKey)?.content || '';
  const [noteDraft, setNoteDraft] = useState(existingNote);
  const [savedNotice, setSavedNotice] = useState(false);
  const noticeTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);

  useEffect(() => {
    setNoteDraft(existingNote);
  }, [existingNote, chapterKey]);

  const videoId = getVideoId(chat);
  // Seek embedded YouTube iframe via official postMessage command without reloading
  useEffect(() => {
    if (seekToSeconds === null || !iframeRef.current?.contentWindow) return;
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
      // Ignore cross-origin postMessage noise
    }
  }, [seekToSeconds, seekTrigger]);

  const handleSaveNote = async () => {
    try {
      await onSavePersonalNote(chapterKey, noteDraft);
      setSavedNotice(true);
      window.clearTimeout(noticeTimer.current);
      noticeTimer.current = window.setTimeout(() => setSavedNotice(false), 1500);
    } catch {
      // Error surfaced via global banner.
    }
  };

  const bookmarks: BookmarkType[] = chat.bookmarks || [];

  return (
    <aside className="h-full flex flex-col bg-[var(--ng-surface)] border-l border-[var(--ng-border)] text-[var(--ng-text)] overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--ng-border)] px-4 py-2">
        <h2 className="text-sm font-semibold">Study companion</h2>
        <button type="button" ref={closeRef} onClick={onClose} aria-label="Close study companion"
          className="cursor-pointer rounded-lg p-2 hover:bg-[var(--ng-surface-alt)]"><X size={16} /></button>
      </div>
      {visible && videoId && (
        <div className="p-3 border-b border-[var(--ng-border)] bg-[var(--ng-bg)] shrink-0">
          <div className="aspect-video w-full rounded-xl overflow-hidden bg-black border border-[var(--ng-border)]">
            <LecturePlayer iframeRef={iframeRef} videoId={videoId} title={chat.title} seconds={seekToSeconds} />
          </div>
        </div>
      )}

      {/* Companion Sub-Tabs */}
      <div className="px-2.5 pt-2 pb-1.5 border-b border-[var(--ng-border)] grid grid-cols-4 items-stretch gap-1 bg-[var(--ng-surface-alt)] shrink-0">
        {[
          { id: 'tutor', label: 'Ask AI', icon: <MessageSquare className="w-3 h-3" /> },
          { id: 'notes', label: 'My Notes', icon: <NotebookPen className="w-3 h-3" /> },
          { id: 'bookmarks', label: `Saved (${bookmarks.length})`, icon: <Bookmark className="w-3 h-3" /> },
          { id: 'takeaways', label: 'Takeaways', icon: <Sparkles className="w-3 h-3" /> },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={tab === item.id}
                onClick={() => setTab(item.id as CompanionTab)}
            className={`px-0.5 py-1.5 rounded-lg text-[11px] font-medium flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
              tab === item.id
                ? 'bg-[var(--ng-surface)] text-[var(--ng-text)] shadow-2xs font-semibold'
                : 'text-[var(--ng-muted)] hover:text-[var(--ng-text)]'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-hidden">
        {tab === 'tutor' && (
          <ChatBox
            theme={theme}
            videoTitle={chat.title}
            messages={chat.messages}
            onSendMessage={onSendMessage}
            isSending={isSendingChat}
            language={chat.language}
          />
        )}

        {tab === 'notes' && (
          <div className="h-full flex flex-col p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold">
                Personal Notes {activeChapter ? `· ${activeChapter.title.slice(0, 28)}` : ''}
              </div>
              <button
                type="button"
                onClick={handleSaveNote}
                className="px-3 py-1 rounded-lg bg-[var(--ng-button)] text-white text-[11px] font-medium flex items-center gap-1 cursor-pointer"
              >
                {savedNotice ? <Check className="w-3 h-3" /> : null}
                <span>{savedNotice ? 'Saved' : 'Save'}</span>
              </button>
            </div>
            <textarea
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Write your own reminders, mnemonics, or doubts for this chapter..."
              className="flex-1 w-full rounded-xl border border-[var(--ng-border)] bg-[var(--ng-bg)] p-3 text-xs leading-relaxed outline-none focus:border-[var(--ng-accent)] resize-none"
            />
          </div>
        )}

        {tab === 'bookmarks' && (
          <div className="h-full overflow-y-auto p-3.5 space-y-2.5">
            {bookmarks.length === 0 ? (
              <p className="text-xs text-[var(--ng-muted)] text-center py-8">
                Bookmark any concept in the center notes panel to save it here.
              </p>
            ) : (
              bookmarks.map((bm) => (
                <div
                  key={bm.id}
                  className="p-3 rounded-xl border border-[var(--ng-border)] bg-[var(--ng-bg)] flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{bm.title}</div>
                    {typeof bm.timestamp_sec === 'number' && (
                      <button
                        type="button"
                        onClick={() => onSeekTimestamp(bm.timestamp_sec!)}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-mono text-[var(--ng-accent)] hover:underline cursor-pointer"
                      >
                        <Clock className="w-3 h-3" />
                        {formatSeconds(bm.timestamp_sec)}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteBookmark(bm.id)}
                    className="p-1 text-[var(--ng-muted)] hover:text-red-500 cursor-pointer"
                    title="Remove bookmark"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'takeaways' && (
          <div className="h-full overflow-y-auto p-4 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-[var(--ng-learning)]">
              {activeChapter ? activeChapter.title : 'Lecture Takeaways'}
            </div>
            {activeChapter && activeChapter.takeaways.length > 0 ? (
              <ul className="list-disc pl-4 space-y-2 text-xs leading-relaxed">
                {activeChapter.takeaways.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[var(--ng-muted)]">
                Select a structured chapter to view its concise takeaways.
              </p>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};

function getVideoId(chat: ChatDetail): string | null {
  if (chat.source_metadata?.videoId) return chat.source_metadata.videoId;
  const raw = chat.video_url || '';
  const match = raw.match(/(?:v=|youtu\.be\/|shorts\/|live\/)([0-9A-Za-z_-]{11})/);
  return match ? match[1] : null;
}

// Capture the first seek in the URL while the iframe API loads. Later seeks use postMessage.
function LecturePlayer({ iframeRef, videoId, title, seconds }: {
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  videoId: string;
  title: string;
  seconds: number | null;
}) {
  const [start] = useState(() => Math.max(0, Math.floor(seconds ?? 0)));
  return (
    <iframe
      ref={iframeRef}
      className="w-full h-full"
      src={`https://www.youtube.com/embed/${videoId}?enablejsapi=1&rel=0&start=${start}`}
      title={title}
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
      allowFullScreen
    />
  );
}
