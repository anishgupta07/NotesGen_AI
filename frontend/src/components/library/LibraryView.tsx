import { languageLabels } from '../../types';
import React, { useState } from 'react';
import {
  Bookmark,
  Check,
  Clock,
  Edit2,
  FolderOpen,
  HelpCircle,
  Layers,
  Trash2,
} from 'lucide-react';
import { Bookmark as BookmarkType, ChatSummary, Folder, PracticeAttempt } from '../../types';
import { getChatTitle } from '../../utils/chatTitle';
import { formatSeconds } from '../../utils/formatTime';
import { SidebarNavKey } from '../layout/Sidebar';

interface LibraryViewProps {
  mode: Exclude<SidebarNavKey, 'home'>;
  chats: ChatSummary[];
  folders: Folder[];
  bookmarks: BookmarkType[];
  practiceHistory: PracticeAttempt[];
  selectedFolderId: string | null;
  searchQuery: string;
  onSelectChat: (chatId: string, initialTab?: 'understand' | 'revise' | 'practice') => void;
  onRenameChat: (chatId: string, newTitle: string) => Promise<void>;
  onChangeChatFolder: (chatId: string, folderId: string | null, subject?: string) => Promise<void>;
  onDeleteChat: (chatId: string) => Promise<void>;
  onDeleteBookmark: (bookmarkId: string) => Promise<void>;
  onRenameFolder: (folderId: string, name: string) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onClearFolderFilter: () => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  mode,
  chats,
  folders,
  bookmarks,
  practiceHistory,
  selectedFolderId,
  searchQuery,
  onSelectChat,
  onRenameChat,
  onChangeChatFolder,
  onDeleteChat,
  onDeleteBookmark,
  onRenameFolder,
  onDeleteFolder,
  onClearFolderFilter,
}) => {
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [folderDraft, setFolderDraft] = useState('');

  const [languageFolder, setLanguageFolder] = useState('all');
  const matches = chats.filter((c) => {
    const matchesQuery =
      !searchQuery.trim() ||
      getChatTitle(c).toLowerCase().includes(searchQuery.toLowerCase()) ||
      (c.subject || '').toLowerCase().includes(searchQuery.toLowerCase());

    if (!matchesQuery) return false;
    if (!selectedFolderId) return true;
    if (selectedFolderId.startsWith('subject:')) {
      const targetSub = selectedFolderId.slice('subject:'.length).toLowerCase();
      return (c.subject || '').toLowerCase() === targetSub;
    }
    return c.folder_id === selectedFolderId;
  });

  const filteredChats = mode === 'library' && languageFolder !== 'all'
    ? matches.filter(chat => chat.language === languageFolder)
    : matches;

  if (mode === 'bookmarks') {
    return (
      <div className="ng-library max-w-4xl mx-auto py-8 px-4 md:px-8 space-y-6">
        <div>
          <h1 className="text-2xl font-display font-bold">Saved Concept Bookmarks</h1>
          <p className="text-xs text-[var(--ng-muted)] mt-1">
            Jump straight back to important concepts and lecture timestamps.
          </p>
        </div>

        {bookmarks.length === 0 ? (
          <div className="rounded-2xl elevated-card p-8 text-center text-sm text-[var(--text-muted)]">
            No bookmarks yet. Open any lecture and click the bookmark icon next to a concept.
          </div>
        ) : (
          <div className="ng-cards space-y-2.5">
            {bookmarks.map((bm) => (
              <div
                key={bm.id}
                className="elevated-card p-4 rounded-2xl flex items-center justify-between gap-3 hover:border-indigo-500/40 transition"
              >
                <button
                  type="button"
                  onClick={() => onSelectChat(bm.chat_id, 'understand')}
                  className="text-left min-w-0 flex-1 cursor-pointer"
                >
                  <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--accent)] font-semibold">
                    <Bookmark className="w-3.5 h-3.5" />
                    <span className="truncate">{bm.chat_title || 'Lecture'}</span>
                    {typeof bm.timestamp_sec === 'number' && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-500/12">
                        <Clock className="w-3 h-3" />
                        {formatSeconds(bm.timestamp_sec)}
                      </span>
                    )}
                  </div>
                  <div className="font-display text-sm font-semibold mt-1">{bm.title}</div>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteBookmark(bm.id)}
                  className="p-2 rounded-lg text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                  title="Delete bookmark"
                  aria-label="Delete bookmark"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (mode === 'revision') {
    return (
      <div className="ng-library max-w-4xl mx-auto py-8 px-4 md:px-8 space-y-6">
        <div>
          <h1 className="text-2xl font-display font-bold">Revision Hub</h1>
          <p className="text-xs text-[var(--ng-muted)] mt-1">
            Open any lecture directly in Revise mode for flashcards, formulas, and quick recall.
          </p>
        </div>

        <div className="ng-cards grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredChats.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectChat(c.id, 'revise')}
              className="elevated-card text-left p-5 rounded-2xl hover:border-indigo-500/40 hover:-translate-y-0.5 transition-all cursor-pointer flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                  {c.subject || 'General'}
                </div>
                <div className="font-display text-sm font-bold truncate mt-1">{getChatTitle(c)}</div>
              </div>
              <span className="px-3 py-1.5 rounded-lg bg-[var(--bg-subtle)] border hairline text-xs font-medium flex items-center gap-1.5 shrink-0">
                <Layers className="w-3.5 h-3.5 text-[var(--accent)]" />
                Revise
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (mode === 'practice') {
    const needsRevision = practiceHistory.filter((p) => p.needs_revision);
    return (
      <div className="ng-library max-w-4xl mx-auto py-8 px-4 md:px-8 space-y-6">
        <div>
          <h1 className="text-2xl font-display font-bold">Practice & Weak Areas</h1>
          <p className="text-xs text-[var(--ng-muted)] mt-1">
            Review concepts you flagged for revision or jump into any lecture&apos;s Practice tab.
          </p>
        </div>

        {needsRevision.length > 0 && (
          <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] p-4 space-y-2.5">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-500 dark:text-amber-400">
              Flagged for Revision ({needsRevision.length})
            </div>
            <div className="ng-cards space-y-2">
              {needsRevision.slice(0, 8).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectChat(item.chat_id, 'practice')}
                  className="w-full text-left p-3 rounded-xl border hairline bg-[var(--bg-card)] hover:border-indigo-500/40 flex items-center justify-between text-xs cursor-pointer transition"
                >
                  <span className="font-medium truncate">
                    {item.chat_title || 'Lecture'} · Question {item.question_id}
                  </span>
                  <span className="text-[var(--accent)] font-semibold shrink-0">Practice →</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="ng-cards grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredChats.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectChat(c.id, 'practice')}
              className="elevated-card text-left p-5 rounded-2xl hover:border-emerald-500/40 hover:-translate-y-0.5 transition-all cursor-pointer flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--emerald)]">
                  {c.subject || 'General'}
                </div>
                <div className="font-display text-sm font-bold truncate mt-1">{getChatTitle(c)}</div>
              </div>
              <span className="px-3 py-1.5 rounded-lg bg-emerald-500/12 border border-emerald-500/25 text-[var(--emerald)] text-xs font-medium flex items-center gap-1.5 shrink-0">
                <HelpCircle className="w-3.5 h-3.5" />
                Quiz
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // Default: My Library
  const activeFolder = folders.find((f) => f.id === selectedFolderId);

  return (
    <div className="ng-library max-w-4xl mx-auto py-8 px-4 md:px-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-display font-bold">
            {activeFolder ? activeFolder.name : 'My Lecture Library'}
          </h1>
          <p className="text-xs text-[var(--ng-muted)] mt-1">
            Organize saved lectures by subject folder, rename notes, or resume studying.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {activeFolder && (
            <>
              {editingFolderId === activeFolder.id ? (
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={folderDraft}
                    onChange={(e) => setFolderDraft(e.target.value)}
                    className="px-2.5 py-1 rounded-lg border border-[var(--ng-border)] bg-[var(--ng-bg)] text-xs"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (folderDraft.trim()) await onRenameFolder(activeFolder.id, folderDraft.trim());
                      setEditingFolderId(null);
                    }}
                    className="p-1.5 rounded-lg bg-[var(--ng-button)] text-white cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingFolderId(activeFolder.id);
                      setFolderDraft(activeFolder.name);
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--ng-border)] text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Edit2 className="w-3 h-3" />
                    Rename Folder
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteFolder(activeFolder.id)}
                    className="px-2.5 py-1.5 rounded-lg border border-rose-500/30 text-rose-500 dark:text-rose-400 hover:bg-rose-500/10 text-xs flex items-center gap-1 cursor-pointer transition"
                  >
                    <Trash2 className="w-3 h-3" />
                    Delete
                  </button>
                </>
              )}
            </>
          )}
          {selectedFolderId && (
            <button
              type="button"
              onClick={onClearFolderFilter}
              className="px-3 py-1.5 rounded-lg bg-[var(--ng-surface-alt)] text-xs cursor-pointer"
            >
              Show All
            </button>
          )}
        </div>
      </div>

      <nav aria-label="Language folders" className="flex flex-wrap gap-2">
        {Object.entries({ all: 'All languages', ...languageLabels }).map(([id, label]) => {
          const count = id === 'all' ? matches.length : matches.filter(chat => chat.language === id).length;
          return <button key={id} type="button" aria-pressed={languageFolder === id}
            onClick={() => setLanguageFolder(id)}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border hairline bg-[var(--bg-card)] px-3 py-2 text-xs font-medium aria-pressed:border-indigo-500 aria-pressed:bg-indigo-500/12 aria-pressed:text-[var(--accent)] transition">
            <FolderOpen size={14} />{label}<span className="font-mono text-[11px] tabular-nums opacity-70">{count}</span>
          </button>;
        })}
      </nav>
      {filteredChats.length === 0 ? (
        <div className="rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-8 text-center text-sm text-[var(--ng-muted)]">
          No lectures match this filter.
        </div>
      ) : (
        <div className="ng-cards space-y-3">
          {filteredChats.map((chat) => {
            const isEditing = editingChatId === chat.id;
            return (
              <div
                key={chat.id}
                className="p-4 rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={titleDraft}
                        onChange={(e) => setTitleDraft(e.target.value)}
                        className="flex-1 bg-[var(--ng-bg)] border border-[var(--ng-accent)] rounded-lg px-2.5 py-1 text-sm outline-none"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (titleDraft.trim()) await onRenameChat(chat.id, titleDraft.trim());
                          setEditingChatId(null);
                        }}
                        className="px-3 py-1 rounded-lg bg-[var(--ng-button)] text-white text-xs cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectChat(chat.id, 'understand')}
                      className="text-left w-full cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--ng-accent)] font-semibold uppercase tracking-wider">
                        <span>{chat.subject || 'General'}</span>
                        <span>·</span>
                        <span className="text-[var(--ng-muted)]">
                          {languageLabels[chat.language] || 'English'}
                        </span>
                        <span>·</span>
                        <span className="text-[var(--ng-muted)]">
                          {new Date(chat.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      <div className="text-base font-display font-bold mt-0.5 hover:text-[var(--accent)] transition truncate">
                        {getChatTitle(chat)}
                      </div>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {folders.length > 0 && (
                    <div className="flex items-center gap-1 text-xs">
                      <FolderOpen className="w-3.5 h-3.5 text-[var(--ng-muted)]" />
                      <select
                        value={chat.folder_id || ''}
                        onChange={(e) => {
                          const fId = e.target.value || null;
                          const fObj = folders.find((f) => f.id === fId);
                          onChangeChatFolder(chat.id, fId, fObj?.subject);
                        }}
                        className="bg-[var(--ng-bg)] border border-[var(--ng-border)] rounded-lg px-2 py-1 text-xs outline-none cursor-pointer"
                      >
                        <option value="">Unassigned</option>
                        {folders.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setEditingChatId(chat.id);
                      setTitleDraft(getChatTitle(chat));
                    }}
                    className="p-1.5 rounded-lg text-[var(--ng-muted)] hover:text-[var(--ng-text)] hover:bg-[var(--ng-surface-alt)] cursor-pointer"
                    title="Rename lecture"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteChat(chat.id)}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                    title="Delete lecture"
                    aria-label="Delete lecture"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
