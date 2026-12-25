import React, { useState } from 'react';
import {
  Bookmark,
  BookOpen,
  FolderPlus,
  HelpCircle,
  Home,
  Layers,
  Library,
  LogOut,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
} from 'lucide-react';
import { ChatSummary, Folder, User } from '../../types';
import { getChatTitle } from '../../utils/chatTitle';

export type SidebarNavKey = 'home' | 'library' | 'bookmarks' | 'revision' | 'practice';

interface SidebarProps {
  chats: ChatSummary[];
  folders: Folder[];
  activeChatId: string | null;
  activeNav: SidebarNavKey;
  selectedFolderId: string | null;
  searchQuery: string;
  user: User | null;
  onSearchChange: (q: string) => void;
  onNavigate: (nav: SidebarNavKey) => void;
  onSelectFolder: (folderId: string | null) => void;
  onCreateFolder: (name: string) => Promise<void>;
  onSelectChat: (id: string) => void;
  onNewNotes: () => void;
  onOpenCommandPalette: () => void;
  onOpenSettings: () => void;
  onOpenAuth: () => void;
  onLogout: () => void;
  onToggleSidebar: () => void;
}

const DEFAULT_SUBJECTS = [
  'System Design',
  'Data Structures',
  'AI Engineering',
  'Mathematics',
];

const SUBJECT_DOTS = ['bg-indigo-500', 'bg-emerald-500', 'bg-amber-500', 'bg-cyan-500'];

function getInitials(name?: string): string {
  if (!name) return 'NG';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('') || 'NG';
}

export const Sidebar: React.FC<SidebarProps> = ({
  chats,
  folders,
  activeChatId,
  activeNav,
  selectedFolderId,
  searchQuery,
  user,
  onSearchChange,
  onNavigate,
  onSelectFolder,
  onCreateFolder,
  onSelectChat,
  onNewNotes,
  onOpenCommandPalette,
  onOpenSettings,
  onOpenAuth,
  onLogout,
  onToggleSidebar,
}) => {
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const handleCreateFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    await onCreateFolder(newFolderName.trim());
    setNewFolderName('');
    setCreatingFolder(false);
  };

  const navItems: { id: SidebarNavKey; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: 'Home', icon: <Home className="w-4 h-4" /> },
    { id: 'library', label: 'My Library', icon: <Library className="w-4 h-4" /> },
    { id: 'bookmarks', label: 'Bookmarks', icon: <Bookmark className="w-4 h-4" /> },
    { id: 'revision', label: 'Revision', icon: <Layers className="w-4 h-4" /> },
    { id: 'practice', label: 'Practice', icon: <HelpCircle className="w-4 h-4" /> },
  ];

  const subjectFolders =
    folders.length > 0
      ? folders
      : DEFAULT_SUBJECTS.map((name) => ({
          id: `subject:${name}`,
          user_id: '',
          name,
          subject: name,
          chat_count: chats.filter((c) => (c.subject || '').toLowerCase() === name.toLowerCase()).length,
          created_at: '',
        }));

  return (
    <aside className="w-[264px] h-screen glass-panel border-r hairline text-[var(--text-primary)] flex flex-col p-4 shrink-0 select-none">
      {/* Brand + Collapse */}
      <div className="flex items-center justify-between mb-5 px-1">
        <button
          type="button"
          onClick={onNewNotes}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <span className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-[var(--accent)]">
            <BookOpen className="w-4 h-4" />
          </span>
          <span className="font-display font-bold text-base tracking-tight">
            NotesGen <span className="text-[var(--accent)]">AI</span>
          </span>
        </button>
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label="Collapse sidebar"
          title="Collapse sidebar"
          className="p-1.5 rounded-lg text-[var(--text-body)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {/* + New Notes */}
      <button
        type="button"
        onClick={onNewNotes}
        className="w-full py-2.5 px-4 rounded-xl text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 flex items-center justify-center gap-2 mb-3 transition hover:brightness-110 cursor-pointer ng-brand-gradient"
      >
        <Plus className="w-4 h-4" strokeWidth={2.2} />
        <span>New Notes</span>
      </button>

      {/* Search Notes with ⌘K trigger */}
      <div className="relative flex items-center mb-5">
        <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search Notes"
          aria-label="Search Notes"
          className="w-full pl-8 pr-11 py-2 rounded-xl border hairline bg-[var(--bg-subtle)] hover:border-indigo-500/30 focus:border-[var(--accent)] focus:ring-2 focus:ring-indigo-500/20 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition"
        />
        <button
          type="button"
          onClick={onOpenCommandPalette}
          title="Open command palette"
          className="absolute right-2 font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-hover)] text-[var(--text-body)] hover:text-[var(--text-primary)] cursor-pointer transition"
        >
          ⌘K
        </button>
      </div>

      {/* Main Nav + Subjects + Recent */}
      <div className="flex-1 overflow-y-auto space-y-6 pr-0.5">
        <nav className="space-y-1 text-sm">
          {navItems.map((item) => {
            const active = activeNav === item.id && !activeChatId;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl transition cursor-pointer ${
                  active
                    ? 'bg-indigo-500/12 text-[var(--accent)] font-medium'
                    : 'text-[var(--text-body)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* MY SUBJECTS */}
        <div>
          <div className="flex items-center justify-between px-2 mb-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              My Subjects
            </span>
            <div className="flex items-center gap-1.5">
              {selectedFolderId && (
                <button
                  type="button"
                  onClick={() => onSelectFolder(null)}
                  className="font-mono text-[10px] text-[var(--accent)] hover:underline cursor-pointer"
                >
                  All
                </button>
              )}
              <button
                type="button"
                onClick={() => setCreatingFolder((v) => !v)}
                aria-label="New subject folder"
                title="New subject folder"
                className="text-[var(--text-muted)] hover:text-[var(--accent)] transition cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {creatingFolder && (
            <form onSubmit={handleCreateFolderSubmit} className="px-1 pb-2 flex gap-1.5">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setCreatingFolder(false);
                    setNewFolderName('');
                  }
                }}
                placeholder="Folder name..."
                className="flex-1 min-w-0 bg-[var(--bg-subtle)] border hairline focus:border-[var(--accent)] rounded-lg px-2.5 py-1.5 text-xs outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                autoFocus
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-[11px] font-medium cursor-pointer"
              >
                Add
              </button>
            </form>
          )}

          <div className="space-y-1 text-xs">
            {subjectFolders.map((folder, i) => {
              const isSelected = selectedFolderId === folder.id;
              return (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => {
                    onSelectFolder(isSelected ? null : folder.id);
                    onNavigate('library');
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg transition cursor-pointer ${
                    isSelected
                      ? 'bg-indigo-500/12 text-[var(--accent)] font-semibold'
                      : 'text-[var(--text-body)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${SUBJECT_DOTS[i % SUBJECT_DOTS.length]}`} />
                    <span className="truncate">{folder.name}</span>
                  </span>
                  <span className="font-mono text-[10px] opacity-60">
                    {folder.chat_count || 0}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* RECENT LECTURES */}
        <div>
          <div className="px-2 mb-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Recent Lectures
          </div>
          {chats.length === 0 ? (
            <div className="px-2.5 py-1.5 text-xs text-[var(--text-muted)]">No saved lectures yet</div>
          ) : (
            <div className="space-y-1 text-xs">
              {chats.slice(0, 8).map((chat) => (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => onSelectChat(chat.id)}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg truncate transition cursor-pointer ${
                    activeChatId === chat.id
                      ? 'bg-indigo-500/12 text-[var(--accent)] font-medium'
                      : 'text-[var(--text-body)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                  title={getChatTitle(chat)}
                >
                  {getChatTitle(chat)}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* User Footer */}
      <div className="pt-3 mt-3 border-t hairline flex items-center justify-between gap-2 px-1">
        <button
          type="button"
          onClick={user ? onOpenSettings : onOpenAuth}
          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
        >
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center text-white text-xs font-bold shrink-0">
            {getInitials(user?.name)}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold leading-tight truncate">
              {user ? user.name : 'Sign In'}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              {user?.is_owner ? 'Owner Workspace' : 'Study Workspace'}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings"
            title="Settings"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
          {user && (
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign Out"
              title="Sign Out"
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};
