import React, { useState } from 'react';
import {
  Bookmark,
  FolderOpen,
  FolderPlus,
  HelpCircle,
  Home,
  Layers,
  Library,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  User as UserIcon,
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
  onOpenSettings: () => void;
  onOpenAuth: () => void;
  onToggleSidebar: () => void;
}

const DEFAULT_SUBJECTS = [
  'Data Structures',
  'AI Engineering',
  'Computer Science',
  'Mathematics',
  'Other Subjects',
];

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
  onOpenSettings,
  onOpenAuth,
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
      : DEFAULT_SUBJECTS.map((name) => ({ id: `subject:${name}`, user_id: '', name, subject: name, chat_count: 0, created_at: '' }));

  return (
    <aside className="w-64 h-screen bg-[var(--ng-sidebar)] border-r border-[var(--ng-border)] text-[var(--ng-text)] flex flex-col shrink-0 select-none">
      {/* Brand + Collapse */}
      <div className="px-4 py-3.5 flex items-center justify-between border-b border-[var(--ng-border)]">
        <button
          type="button"
          onClick={onNewNotes}
          className="font-serif font-bold text-base tracking-tight flex items-center gap-2 cursor-pointer"
        >
          <span className="w-2.5 h-2.5 rounded-full bg-[var(--ng-accent)]" />
          <span>NotesGen AI</span>
        </button>
        <button
          type="button"
          onClick={onToggleSidebar}
          className="p-1.5 rounded-lg text-[var(--ng-muted)] hover:bg-[var(--ng-surface-alt)] cursor-pointer"
          title="Collapse sidebar"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {/* + New Notes & Search */}
      <div className="p-3 space-y-2.5">
        <button
          type="button"
          onClick={onNewNotes}
          className="w-full py-2.5 px-3 rounded-xl bg-[var(--ng-button)] hover:bg-[var(--ng-accent-hover)] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>New Notes</span>
        </button>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--ng-muted)] absolute left-3 top-2.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search Notes"
            className="w-full pl-8 pr-3 py-2 rounded-xl bg-[var(--ng-bg)] border border-[var(--ng-border)] focus:border-[var(--ng-accent)] text-xs outline-none"
          />
        </div>
      </div>

      {/* Main Nav + Subjects + Recent */}
      <div className="flex-1 overflow-y-auto px-2.5 space-y-5 pb-4">
        <nav className="space-y-0.5">
          {navItems.map((item) => {
            const active = activeNav === item.id && !activeChatId;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onNavigate(item.id)}
                className={`w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 transition cursor-pointer ${
                  active
                    ? 'bg-[var(--ng-surface)] text-[var(--ng-text)] font-semibold shadow-2xs'
                    : 'text-[var(--ng-muted)] hover:text-[var(--ng-text)] hover:bg-[var(--ng-surface-alt)]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* MY SUBJECTS */}
        <div className="space-y-1">
          <div className="px-2.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--ng-muted)]">
            <span>MY SUBJECTS</span>
            <button
              type="button"
              onClick={() => setCreatingFolder(!creatingFolder)}
              className="hover:text-[var(--ng-accent)] cursor-pointer"
              title="New subject folder"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>

          {creatingFolder && (
            <form onSubmit={handleCreateFolderSubmit} className="px-2 py-1 flex gap-1">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Folder name..."
                className="flex-1 bg-[var(--ng-bg)] border border-[var(--ng-border)] rounded-lg px-2 py-1 text-xs outline-none"
                autoFocus
              />
              <button
                type="submit"
                className="px-2 py-1 rounded-lg bg-[var(--ng-button)] text-white text-[11px] cursor-pointer"
              >
                Add
              </button>
            </form>
          )}

          {subjectFolders.map((folder) => {
            const isSelected = selectedFolderId === folder.id;
            return (
              <button
                key={folder.id}
                type="button"
                onClick={() => {
                  onSelectFolder(isSelected ? null : folder.id);
                  onNavigate('library');
                }}
                className={`w-full px-3 py-1.5 rounded-xl text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--ng-surface)] text-[var(--ng-text)] font-semibold'
                    : 'text-[var(--ng-muted)] hover:text-[var(--ng-text)] hover:bg-[var(--ng-surface-alt)]'
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <FolderOpen className="w-3.5 h-3.5 text-[var(--ng-accent)] shrink-0" />
                  <span className="truncate">{folder.name}</span>
                </span>
                {typeof folder.chat_count === 'number' && folder.chat_count > 0 && (
                  <span className="text-[10px] font-mono">{folder.chat_count}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* RECENT LECTURES */}
        <div className="space-y-1">
          <div className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-[var(--ng-muted)]">
            RECENT LECTURES
          </div>
          {chats.length === 0 ? (
            <div className="px-3 py-2 text-[11px] text-[var(--ng-muted)]">No saved lectures yet</div>
          ) : (
            chats.slice(0, 8).map((chat) => (
              <button
                key={chat.id}
                type="button"
                onClick={() => onSelectChat(chat.id)}
                className={`w-full text-left px-3 py-2 rounded-xl text-xs transition cursor-pointer truncate ${
                  activeChatId === chat.id
                    ? 'bg-[var(--ng-surface)] text-[var(--ng-text)] font-semibold border border-[var(--ng-accent)]/40'
                    : 'text-[var(--ng-muted)] hover:text-[var(--ng-text)] hover:bg-[var(--ng-surface-alt)]'
                }`}
                title={getChatTitle(chat)}
              >
                {getChatTitle(chat)}
              </button>
            ))
          )}
        </div>
      </div>

      {/* Footer: Profile & Settings */}
      <div className="p-2.5 border-t border-[var(--ng-border)] flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={user ? onOpenSettings : onOpenAuth}
          className="flex-1 px-2.5 py-2 rounded-xl hover:bg-[var(--ng-surface-alt)] flex items-center gap-2 text-xs min-w-0 cursor-pointer"
        >
          <UserIcon className="w-4 h-4 text-[var(--ng-accent)] shrink-0" />
          <span className="truncate font-medium">{user ? user.name : 'Sign In'}</span>
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          className="p-2 rounded-xl text-[var(--ng-muted)] hover:text-[var(--ng-text)] hover:bg-[var(--ng-surface-alt)] cursor-pointer"
          title="Settings"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
};
