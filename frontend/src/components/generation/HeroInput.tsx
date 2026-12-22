import { languageLabels } from '../../types';
import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileText,
  FolderOpen,
  ListVideo,
  Loader2,
  Play,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Video,
} from 'lucide-react';
import {
  ChatSummary,
  Folder,
  LanguageMode,
  PlaylistDiscovery,
  StudyStyleMode,
} from '../../types';
import { getChatTitle } from '../../utils/chatTitle';
import { formatSeconds } from '../../utils/formatTime';

interface HeroInputProps {
  onStartYouTube: (payload: {
    url: string;
    language: LanguageMode;
    style: StudyStyleMode;
    timeline_mode: 'full' | 'custom';
    start_time?: string;
    end_time?: string;
    subject_hint?: string;
    folder_id?: string;
  }) => void;
  onDiscoverPlaylist: (url: string) => Promise<PlaylistDiscovery>;
  onStartPlaylistQueue: (payload: {
    urls: string[];
    language: LanguageMode;
    style: StudyStyleMode;
    subject_hint?: string;
    folder_id?: string;
  }) => void;
  onStartUpload: (
    file: File,
    language: LanguageMode,
    style: StudyStyleMode,
    subjectHint?: string,
    folderId?: string
  ) => void;
  isSubmitting: boolean;
  recentChats: ChatSummary[];
  folders: Folder[];
  onSelectChat: (id: string) => void;
  onSelectFolderFilter: (folderId: string) => void;
}

const EXAMPLE_LECTURE_URL = 'https://www.youtube.com/watch?v=8hly31xKli0';

export const HeroInput: React.FC<HeroInputProps> = ({
  onStartYouTube,
  onDiscoverPlaylist,
  onStartPlaylistQueue,
  onStartUpload,
  isSubmitting,
  recentChats,
  folders,
  onSelectChat,
  onSelectFolderFilter,
}) => {
  const [inputMode, setInputMode] = useState<'youtube' | 'playlist' | 'upload'>('youtube');
  const [url, setUrl] = useState('');
  const [playlistUrl, setPlaylistUrl] = useState('');
  const [playlistData, setPlaylistData] = useState<PlaylistDiscovery | null>(null);
  const [selectedPlaylistUrls, setSelectedPlaylistUrls] = useState<Set<string>>(new Set());
  const [discoveringPlaylist, setDiscoveringPlaylist] = useState(false);
  const [playlistError, setPlaylistError] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [language, setLanguage] = useState<LanguageMode>('english');
  const [style, setStyle] = useState<StudyStyleMode>('detailed');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [timelineMode, setTimelineMode] = useState<'full' | 'custom'>('full');
  const [startTime, setStartTime] = useState('00:00');
  const [endTime, setEndTime] = useState('15:00');
  const [subjectHint, setSubjectHint] = useState('');
  const [folderId, setFolderId] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (inputMode === 'youtube') {
      if (!url.trim()) return;
      onStartYouTube({
        url: url.trim(),
        language,
        style,
        timeline_mode: timelineMode,
        start_time: timelineMode === 'custom' ? startTime : undefined,
        end_time: timelineMode === 'custom' ? endTime : undefined,
        subject_hint: subjectHint.trim() || undefined,
        folder_id: folderId || undefined,
      });
    } else if (inputMode === 'upload') {
      if (!selectedFile) return;
      onStartUpload(
        selectedFile,
        language,
        style,
        subjectHint.trim() || undefined,
        folderId || undefined
      );
    } else if (inputMode === 'playlist') {
      if (!playlistData) {
        await handleFetchPlaylist();
      } else if (selectedPlaylistUrls.size > 0) {
        onStartPlaylistQueue({
          urls: Array.from(selectedPlaylistUrls),
          language,
          style,
          subject_hint: subjectHint.trim() || playlistData.title,
          folder_id: folderId || undefined,
        });
      }
    }
  };

  const handleFetchPlaylist = async () => {
    if (!playlistUrl.trim()) return;
    setDiscoveringPlaylist(true);
    setPlaylistError(null);
    try {
      const data = await onDiscoverPlaylist(playlistUrl.trim());
      setPlaylistData(data);
      setSelectedPlaylistUrls(new Set(data.videos.slice(0, 2).map((v) => v.url)));
    } catch (err: any) {
      setPlaylistError(err.message || 'Could not load playlist');
      setPlaylistData(null);
    } finally {
      setDiscoveringPlaylist(false);
    }
  };

  const togglePlaylistItem = (itemUrl: string) => {
    setSelectedPlaylistUrls((prev) => {
      const next = new Set(prev);
      if (next.has(itemUrl)) next.delete(itemUrl);
      else next.add(itemUrl);
      return next;
    });
  };

  const continueLearning = recentChats.filter((c) => {
    const done = c.progress?.understood_chapters?.length || 0;
    const total = c.coverage_report?.chaptersCovered || 0;
    return c.last_chapter_id || (total > 0 && done < total);
  });

  return (
    <div className="ng-home max-w-4xl mx-auto py-10 md:py-14 px-4 md:px-6 space-y-12 text-[var(--ng-text)]">
      {/* Hero Header */}
      <div className="text-center space-y-3">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--ng-surface-alt)] border border-[var(--ng-border)] text-[11px] font-semibold text-[var(--ng-accent)]">
          <span className="ng-signal" aria-hidden="true">
            <Play size={12} fill="currentColor" />
            <i /><i /><i /><i /><i /><i /><i />
            <FileText size={14} />
          </span>
          <span>Multimodal Lecture Intelligence</span>
        </div>

        <h1 className="text-3xl md:text-5xl font-serif font-bold tracking-tight leading-[1.12]">
          Don&apos;t just watch. <span className="ng-emphasis">Understand.</span>
        </h1>

        <p className="text-sm md:text-base text-[var(--ng-muted)] max-w-xl mx-auto leading-relaxed">
          Turn lectures into structured notes, visual explanations, revision sheets and interactive practice.
        </p>
      </div>

      {/* Input Workspace Card */}
      <form
        onSubmit={handleSubmit}
        className="bg-[var(--ng-surface)] border border-[var(--ng-border)] rounded-2xl shadow-xs p-4 md:p-5 space-y-4"
      >
        {/* Mode Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ng-border)] pb-3">
          <div className="flex items-center gap-1 bg-[var(--ng-surface-alt)] p-1 rounded-xl border border-[var(--ng-border)]">
            {[
              { id: 'youtube', label: 'YouTube Video', icon: <Video className="w-3.5 h-3.5" /> },
              { id: 'playlist', label: 'Playlist', icon: <ListVideo className="w-3.5 h-3.5" /> },
              { id: 'upload', label: 'Upload Audio / Video', icon: <Upload className="w-3.5 h-3.5" /> },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={inputMode === tab.id}
                onClick={() => setInputMode(tab.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                  inputMode === tab.id
                    ? 'bg-[var(--ng-surface)] text-[var(--ng-text)] shadow-2xs font-semibold'
                    : 'text-[var(--ng-muted)] hover:text-[var(--ng-text)]'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          {inputMode === 'youtube' && (
            <button
              type="button"
              onClick={() => {
                setUrl(EXAMPLE_LECTURE_URL);
                setSubjectHint('Data Structures');
              }}
              className="text-xs font-medium text-[var(--ng-learning)] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <Play className="w-3 h-3" />
              <span>Try example lecture</span>
            </button>
          )}
        </div>

        {/* Input Field */}
        {inputMode === 'youtube' && (
          <div className="ng-enter flex flex-col md:flex-row gap-2.5">
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Paste a public YouTube lecture URL (e.g. https://www.youtube.com/watch?v=...)"
              className="flex-1 bg-[var(--ng-bg)] border border-[var(--ng-border)] focus:border-[var(--ng-accent)] rounded-xl px-4 py-3 text-sm outline-none"
              required
            />
          </div>
        )}

        {inputMode === 'playlist' && (
          <div className="ng-enter space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={playlistUrl}
                onChange={(e) => {
                  setPlaylistUrl(e.target.value);
                  setPlaylistData(null);
                  setSelectedPlaylistUrls(new Set<string>());
                }}
                placeholder="Paste a public YouTube playlist URL (?list=...)"
                className="flex-1 bg-[var(--ng-bg)] border border-[var(--ng-border)] focus:border-[var(--ng-accent)] rounded-xl px-4 py-2.5 text-sm outline-none"
              />
              <button
                type="button"
                onClick={handleFetchPlaylist}
                disabled={discoveringPlaylist || !playlistUrl.trim()}
                className="px-4 py-2.5 rounded-xl bg-[var(--ng-surface-alt)] border border-[var(--ng-border)] hover:border-[var(--ng-accent)] text-xs font-semibold cursor-pointer disabled:opacity-40 flex items-center justify-center gap-1.5"
              >
                {discoveringPlaylist ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>Load Lectures</span>
              </button>
            </div>
            {playlistError && (
              <div className="text-xs text-red-600 dark:text-red-400">{playlistError}</div>
            )}
            {playlistData && (
              <div className="rounded-xl border border-[var(--ng-border)] bg-[var(--ng-bg)] p-3 space-y-2 max-h-56 overflow-y-auto">
                <div className="text-xs font-semibold flex items-center justify-between">
                  <span>{playlistData.title}</span>
                  <span className="text-[11px] text-[var(--ng-muted)]">
                    {selectedPlaylistUrls.size} selected
                  </span>
                </div>
                {playlistData.videos.map((v, idx) => (
                  <label
                    key={v.video_id}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg hover:bg-[var(--ng-surface)] cursor-pointer text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedPlaylistUrls.has(v.url)}
                        onChange={() => togglePlaylistItem(v.url)}
                        className="accent-[var(--ng-accent)]"
                      />
                      <span className="font-mono text-[11px] text-[var(--ng-muted)]">{idx + 1}.</span>
                      <span className="truncate">{v.title}</span>
                    </div>
                    {typeof v.duration_seconds === 'number' && (
                      <span className="font-mono text-[11px] text-[var(--ng-muted)] shrink-0">
                        {formatSeconds(v.duration_seconds)}
                      </span>
                    )}
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        {inputMode === 'upload' && (
          <div className="ng-enter flex flex-col sm:flex-row items-center gap-3 p-4 rounded-xl border border-dashed border-[var(--ng-border)] bg-[var(--ng-bg)]">
            <input
              type="file"
              ref={fileInputRef}
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              accept="audio/*,video/*,.mp3,.wav,.m4a,.mp4,.webm,.ogg"
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-xl bg-[var(--ng-surface)] border border-[var(--ng-border)] hover:border-[var(--ng-accent)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[var(--ng-accent)]" />
              <span>Choose File</span>
            </button>
            <span className="text-xs text-[var(--ng-muted)] truncate flex-1">
              {selectedFile ? selectedFile.name : 'MP3, WAV, M4A, MP4, or WebM lecture recording'}
            </span>
          </div>
        )}

        {/* Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {/* Language Selector */}
            <div className="relative">
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageMode)}
                className="text-xs font-medium bg-[var(--ng-bg)] border border-[var(--ng-border)] rounded-xl pl-3 pr-7 py-2 appearance-none cursor-pointer outline-none"
              >
                <option value="english">English</option>
                <option value="hinglish">Hinglish</option>
                <option value="bilingual">Hinglish + English</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[var(--ng-muted)] absolute right-2 top-2.5 pointer-events-none" />
            </div>

            {/* Study Format Selector */}
            <div className="relative">
              <select
                value={style}
                onChange={(e) => setStyle(e.target.value as StudyStyleMode)}
                className="text-xs font-medium bg-[var(--ng-bg)] border border-[var(--ng-border)] rounded-xl pl-3 pr-7 py-2 appearance-none cursor-pointer outline-none"
              >
                <option value="detailed">Detailed Study Notes</option>
                <option value="cheatsheet">Quick Cheat Sheet</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[var(--ng-muted)] absolute right-2 top-2.5 pointer-events-none" />
            </div>

            {/* Collapsed Advanced Options Toggle */}
            <button
              type="button"
              aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced(!showAdvanced)}
              className="text-xs text-[var(--ng-muted)] hover:text-[var(--ng-text)] px-2.5 py-2 rounded-xl border border-transparent hover:border-[var(--ng-border)] flex items-center gap-1 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Advanced</span>
              {showAdvanced ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            </button>
          </div>

          <button
            type="submit"
            disabled={
              isSubmitting ||
              (inputMode === 'youtube' && !url.trim()) ||
              (inputMode === 'upload' && !selectedFile) ||
              (inputMode === 'playlist' && !playlistUrl.trim() && selectedPlaylistUrls.size === 0)
            }
            className="px-5 py-2.5 rounded-xl bg-[var(--ng-button)] hover:bg-[var(--ng-accent-hover)] disabled:opacity-40 text-white text-xs md:text-sm font-semibold flex items-center gap-2 transition cursor-pointer"
          >
            {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>
              {inputMode === 'playlist' && playlistData
                ? `Generate Selected (${selectedPlaylistUrls.size})`
                : 'Generate Notes'}
            </span>
          </button>
        </div>

        {/* Collapsed Advanced Options */}
        {showAdvanced && (
          <div className="ng-enter pt-3 border-t border-[var(--ng-border)] grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-semibold text-[var(--ng-muted)] mb-1">
                Subject / Course (optional)
              </label>
              <input
                type="text"
                value={subjectHint}
                onChange={(e) => setSubjectHint(e.target.value)}
                placeholder="Auto-detected if blank"
                className="w-full bg-[var(--ng-bg)] border border-[var(--ng-border)] rounded-xl px-3 py-2 outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--ng-muted)] mb-1">
                Save to Folder
              </label>
              <select
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                className="w-full bg-[var(--ng-bg)] border border-[var(--ng-border)] rounded-xl px-3 py-2 outline-none"
              >
                <option value="">Auto-assign by subject</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>

            {inputMode === 'youtube' && (
              <div>
                <label className="block text-[11px] font-semibold text-[var(--ng-muted)] mb-1">
                  Timeline Range
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={timelineMode}
                    onChange={(e) => setTimelineMode(e.target.value as any)}
                    className="bg-[var(--ng-bg)] border border-[var(--ng-border)] rounded-xl px-2.5 py-2 outline-none"
                  >
                    <option value="full">Full video</option>
                    <option value="custom">Custom</option>
                  </select>
                  {timelineMode === 'custom' && (
                    <>
                      <input
                        type="text"
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        placeholder="00:00"
                        className="w-16 bg-[var(--ng-bg)] border border-[var(--ng-border)] rounded-xl px-2 py-2 font-mono text-center"
                      />
                      <span>–</span>
                      <input
                        type="text"
                        value={endTime}
                        onChange={(e) => setEndTime(e.target.value)}
                        placeholder="15:00"
                        className="w-16 bg-[var(--ng-bg)] border border-[var(--ng-border)] rounded-xl px-2 py-2 font-mono text-center"
                      />
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </form>

      {/* Continue Learning */}
      {continueLearning.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-serif font-bold">Continue Learning</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {continueLearning.slice(0, 2).map((chat) => {
              const done = chat.progress?.understood_chapters?.length || 0;
              const total = Math.max(done, chat.coverage_report?.chaptersCovered || 1);
              return (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => onSelectChat(chat.id)}
                  className="text-left p-4 rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] hover:border-[var(--ng-learning)] transition cursor-pointer flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ng-learning)]">
                      {chat.subject || 'Lecture'}
                    </div>
                    <div className="text-sm font-semibold truncate mt-0.5">{getChatTitle(chat)}</div>
                    <div className="text-[11px] text-[var(--ng-muted)] mt-1">
                      {done}/{total} chapters understood
                    </div>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-[var(--ng-learning)]/12 text-[var(--ng-learning)] text-xs font-semibold shrink-0">
                    Resume
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Subject Folders */}
      {folders.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-serif font-bold">Subject Folders</h2>
          <div className="flex flex-wrap gap-2.5">
            {folders.map((folder) => (
              <button
                key={folder.id}
                type="button"
                onClick={() => onSelectFolderFilter(folder.id)}
                className="px-3.5 py-2 rounded-xl border border-[var(--ng-border)] bg-[var(--ng-surface)] hover:border-[var(--ng-accent)] text-xs font-medium flex items-center gap-2 cursor-pointer transition"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[var(--ng-accent)]" />
                <span>{folder.name}</span>
                <span className="text-[11px] font-mono text-[var(--ng-muted)]">
                  {folder.chat_count || 0}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Recent Notes */}
      {recentChats.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-serif font-bold">Recent Notes</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {recentChats.slice(0, 6).map((chat) => (
              <button
                key={chat.id}
                type="button"
                onClick={() => onSelectChat(chat.id)}
                className="text-left p-4 rounded-2xl border border-[var(--ng-border)] bg-[var(--ng-surface)] hover:border-[var(--ng-accent)]/60 transition cursor-pointer flex flex-col justify-between min-h-[115px]"
              >
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ng-accent)]">
                    {chat.subject || 'General'}
                  </div>
                  <div className="text-sm font-semibold line-clamp-2 mt-1">
                    {getChatTitle(chat)}
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[var(--ng-muted)] mt-3">
                  <span>{languageLabels[chat.language] || 'English'}</span>
                  <span>{new Date(chat.created_at).toLocaleDateString()}</span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
