import { languageLabels } from '../../types';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Info,
  Link2,
  ListVideo,
  Loader2,
  Play,
  Scissors,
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
  PlaylistVideoItem,
  PracticeAttempt,
  StudyStyleMode,
} from '../../types';
import { getChatTitle } from '../../utils/chatTitle';
import {
  STARTED_PARTS_KEY,
  STUDY_QUEUE_KEY,
  type StudyQueueState,
  type VideoInspectResult,
  type VideoPart,
  extractYouTubeVideoId,
} from '../../utils/studyQueue';
import { StudyQueueCard } from './StudyQueueCard';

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
  onInspectVideo?: (url: string) => Promise<VideoInspectResult>;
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
  practiceHistory?: PracticeAttempt[];
  onSelectChat: (id: string) => void;
  onSelectFolderFilter: (folderId: string) => void;
}

const EXAMPLE_LECTURE_URL = 'https://www.youtube.com/watch?v=8hly31xKli0';

const SUBJECT_BADGES = [
  { cls: 'bg-indigo-500/12 text-indigo-400 border-indigo-500/25', bar: '#6366F1' },
  { cls: 'bg-emerald-500/12 text-emerald-400 border-emerald-500/25', bar: '#10B981' },
  { cls: 'bg-amber-500/12 text-amber-400 border-amber-500/25', bar: '#F59E0B' },
];

const TYPEWRITER_WORDS = ['Understand.', 'Master.', 'Remember.', 'Visualize.'];

function useTypewriter(words: string[]): string {
  const [text, setText] = useState(words[0]);
  const [wordIdx, setWordIdx] = useState(0);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      setText(words[0]);
      return;
    }

    const current = words[wordIdx % words.length];
    let delay = deleting ? 55 : 95;

    if (!deleting && text === current) {
      delay = 1900;
    } else if (deleting && text === '') {
      delay = 320;
    }

    const timer = window.setTimeout(() => {
      if (!deleting && text === current) {
        setDeleting(true);
      } else if (deleting && text === '') {
        setDeleting(false);
        setWordIdx((i) => (i + 1) % words.length);
      } else {
        setText(
          deleting
            ? current.slice(0, Math.max(0, text.length - 1))
            : current.slice(0, text.length + 1)
        );
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [text, wordIdx, deleting, words]);

  return text;
}

export const HeroInput: React.FC<HeroInputProps> = ({
  onStartYouTube,
  onDiscoverPlaylist,
  onInspectVideo,
  onStartUpload,
  isSubmitting,
  recentChats,
  folders,
  practiceHistory = [],
  onSelectChat,
  onSelectFolderFilter,
}) => {
  const [inputMode, setInputMode] = useState<'youtube' | 'playlist' | 'upload'>('youtube');
  const [url, setUrl] = useState('');
  const [playlistUrl, setPlaylistUrl] = useState('');
  const [discoveringPlaylist, setDiscoveringPlaylist] = useState(false);
  const [playlistError, setPlaylistError] = useState<string | null>(null);
  const [inspectingVideo, setInspectingVideo] = useState(false);
  const [videoInfo, setVideoInfo] = useState<VideoInspectResult | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);

  const [queue, setQueue] = useState<StudyQueueState | null>(() => {
    try {
      const raw = localStorage.getItem(STUDY_QUEUE_KEY);
      return raw ? (JSON.parse(raw) as StudyQueueState) : null;
    } catch {
      return null;
    }
  });
  const [savedPlaylistBack, setSavedPlaylistBack] = useState<Extract<StudyQueueState, { kind: 'playlist' }> | null>(null);
  const [startedPartKeys, setStartedPartKeys] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(STARTED_PARTS_KEY);
      return new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set();
    }
  });

  useEffect(() => {
    try {
      if (queue) localStorage.setItem(STUDY_QUEUE_KEY, JSON.stringify(queue));
      else localStorage.removeItem(STUDY_QUEUE_KEY);
    } catch {
      // Ignore quota errors
    }
  }, [queue]);

  const markPartStarted = (key: string) => {
    setStartedPartKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      try {
        localStorage.setItem(STARTED_PARTS_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // Ignore quota errors
      }
      return next;
    });
  };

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
      await handleFetchPlaylist();
    }
  };

  const handleInspectForParts = async (targetUrl = url.trim()) => {
    if (!onInspectVideo || !targetUrl) return;
    setInspectingVideo(true);
    setInspectError(null);
    try {
      const info = await onInspectVideo(targetUrl);
      setVideoInfo(info);
      const dur = info.duration_seconds ?? 0;
      if (dur > 0) {
        const defaultSlice: 10 | 15 | 20 = dur > 3600 ? 15 : 10;
        setSavedPlaylistBack(null);
        setQueue({
          kind: 'parts',
          title: info.title || 'Lecture Video',
          sourceUrl: info.canonical_url,
          videoId: info.video_id,
          durationSeconds: dur,
          sliceMinutes: defaultSlice,
          savedAt: new Date().toISOString(),
        });
      } else {
        setInspectError('Could not detect duration automatically — use Advanced → Time range instead.');
      }
    } catch (err: unknown) {
      setInspectError(err instanceof Error ? err.message : 'Could not inspect video length');
    } finally {
      setInspectingVideo(false);
    }
  };

  const handleFetchPlaylist = async () => {
    if (!playlistUrl.trim()) return;
    setDiscoveringPlaylist(true);
    setPlaylistError(null);
    try {
      const data = await onDiscoverPlaylist(playlistUrl.trim());
      const nextQueue: Extract<StudyQueueState, { kind: 'playlist' }> = {
        kind: 'playlist',
        title: data.title,
        sourceUrl: playlistUrl.trim(),
        videos: data.videos,
        savedAt: new Date().toISOString(),
      };
      setSavedPlaylistBack(nextQueue);
      setQueue(nextQueue);
    } catch (err: unknown) {
      setPlaylistError(err instanceof Error ? err.message : 'Could not load playlist');
    } finally {
      setDiscoveringPlaylist(false);
    }
  };

  const handleGeneratePlaylistVideo = (video: PlaylistVideoItem) => {
    onStartYouTube({
      url: video.url,
      language,
      style,
      timeline_mode: 'full',
      subject_hint: subjectHint.trim() || (queue?.kind === 'playlist' ? queue.title : undefined),
      folder_id: folderId || undefined,
    });
  };

  const handleSplitPlaylistVideo = (video: PlaylistVideoItem) => {
    if (queue?.kind === 'playlist') setSavedPlaylistBack(queue);
    const dur = video.duration_seconds ?? 0;
    if (!dur) return;
    setQueue({
      kind: 'parts',
      title: video.title,
      sourceUrl: video.url,
      videoId: video.video_id,
      durationSeconds: dur,
      sliceMinutes: dur > 3600 ? 15 : 10,
      savedAt: new Date().toISOString(),
    });
  };

  const handleGeneratePart = (
    partsQueue: Extract<StudyQueueState, { kind: 'parts' }>,
    part: VideoPart
  ) => {
    markPartStarted(part.key);
    onStartYouTube({
      url: partsQueue.sourceUrl,
      language,
      style,
      timeline_mode: 'custom',
      start_time: part.startTime,
      end_time: part.endTime,
      subject_hint: subjectHint.trim() || partsQueue.title,
      folder_id: folderId || undefined,
    });
  };

  const metrics = useMemo(() => {
    const understood = recentChats.reduce(
      (sum, c) => sum + (c.progress?.understood_chapters?.length || 0),
      0
    );
    const totalChapters = recentChats.reduce(
      (sum, c) => sum + (c.coverage_report?.chaptersCovered || 0),
      0
    );
    const correct = practiceHistory.filter((p) => p.is_correct).length;
    const accuracy = practiceHistory.length > 0 ? Math.round((correct / practiceHistory.length) * 100) : null;
    return { lectures: recentChats.length, understood, totalChapters, accuracy };
  }, [recentChats, practiceHistory]);

  const continueLearning = recentChats.filter((c) => {
    const done = c.progress?.understood_chapters?.length || 0;
    const total = c.coverage_report?.chaptersCovered || 0;
    return c.last_chapter_id || (total > 0 && done < total);
  });

  const submitDisabled =
    isSubmitting ||
    (inputMode === 'youtube' && !url.trim()) ||
    (inputMode === 'upload' && !selectedFile) ||
    (inputMode === 'playlist' && (!playlistUrl.trim() || discoveringPlaylist));

  const typedWord = useTypewriter(TYPEWRITER_WORDS);

  return (
    <div className="ng-home max-w-5xl w-full mx-auto px-5 sm:px-8 py-10 pb-20 text-[var(--text-primary)]">
      {/* Hero Header */}
      <div className="text-center max-w-2xl mx-auto mb-10 animate-enter">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border hairline bg-[var(--bg-card)] text-xs font-medium text-[var(--text-body)] mb-5">
          <span className="flex items-end gap-[2px] h-3" aria-hidden="true">
            <span className="eq-bar w-[2px] h-3 bg-indigo-400 rounded-full" />
            <span className="eq-bar w-[2px] h-3 bg-cyan-400 rounded-full" style={{ animationDelay: '0.2s' }} />
            <span className="eq-bar w-[2px] h-3 bg-emerald-400 rounded-full" style={{ animationDelay: '0.4s' }} />
          </span>
          <span>Multimodal Lecture Intelligence</span>
        </div>

        <h1
          aria-label="Don't just watch. Understand."
          className="font-display text-4xl sm:text-5xl font-bold tracking-tight leading-[1.1] mb-4"
        >
          Don&apos;t just watch.
          <br />
          <span
            aria-hidden="true"
            className="inline-flex items-center justify-center min-h-[1.15em]"
          >
            <span className="bg-gradient-to-r from-indigo-400 via-cyan-400 to-emerald-400 bg-clip-text text-transparent">
              {typedWord}
            </span>
            <span className="inline-block w-[3px] h-[0.82em] ml-1 rounded-full bg-emerald-400 animate-pulse" />
          </span>
        </h1>

        <p className="text-sm sm:text-base text-[var(--text-body)] leading-relaxed">
          Turn lectures into structured notes, clean visual diagrams, revision checklists, and active recall.
        </p>
      </div>

      {/* Bento Generator Card */}
      <form
        onSubmit={handleSubmit}
        className="elevated-card rounded-2xl p-5 sm:p-6 mb-8 relative overflow-hidden animate-enter"
      >
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-500/50 to-transparent" />

        {/* Source Segmented Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="inline-flex flex-wrap p-1 rounded-xl border hairline bg-[var(--bg-subtle)]">
            {[
              { id: 'youtube', label: 'YouTube Video', icon: <Video className="w-3.5 h-3.5" /> },
              { id: 'playlist', label: 'Playlist', icon: <ListVideo className="w-3.5 h-3.5" /> },
              { id: 'upload', label: 'Upload Audio / Video', icon: <Upload className="w-3.5 h-3.5" /> },
            ].map((tab) => {
              const active = inputMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setInputMode(tab.id as 'youtube' | 'playlist' | 'upload')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                    active
                      ? 'bg-indigo-500 text-white shadow-sm'
                      : 'text-[var(--text-body)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {inputMode === 'youtube' && (
            <button
              type="button"
              onClick={() => {
                setUrl(EXAMPLE_LECTURE_URL);
                setSubjectHint('Data Structures');
              }}
              className="px-3 py-1.5 rounded-lg bg-emerald-500/12 border border-emerald-500/25 text-emerald-500 dark:text-emerald-400 hover:bg-emerald-500/20 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Play className="w-3 h-3" fill="currentColor" />
              <span>Try example lecture</span>
            </button>
          )}
        </div>

        {/* Input Zone */}
        {inputMode === 'youtube' && (
          <div className="mb-4 space-y-2 ng-enter">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1 flex items-center">
                <Link2 className="w-4 h-4 text-[var(--text-muted)] absolute left-4 pointer-events-none" />
                <input
                  type="url"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setVideoInfo(null);
                    setInspectError(null);
                  }}
                  placeholder="Paste a public YouTube lecture URL (e.g., https://www.youtube.com/watch?v=...)"
                  className="w-full pl-11 pr-4 py-3 rounded-xl text-sm border hairline bg-[var(--bg-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition"
                  required
                />
              </div>
              {onInspectVideo && (
                <button
                  type="button"
                  onClick={() => void handleInspectForParts()}
                  disabled={inspectingVideo || !extractYouTubeVideoId(url)}
                  title="Check video duration and split long lectures into 10/15/20 min parts"
                  className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-hover)] border hairline hover:border-indigo-500/40 text-xs font-semibold cursor-pointer disabled:opacity-40 flex items-center justify-center gap-1.5 transition shrink-0"
                >
                  {inspectingVideo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Scissors className="w-3.5 h-3.5 text-[var(--accent)]" />}
                  <span>Split parts</span>
                </button>
              )}
            </div>
            {videoInfo && (
              <p className="text-[11px] font-mono text-[var(--emerald)]">
                Loaded: {videoInfo.title || 'YouTube lecture'}
                {videoInfo.duration_seconds ? ` · ${Math.round(videoInfo.duration_seconds / 60)} min` : ''}
              </p>
            )}
            {inspectError && (
              <p className="text-xs text-rose-500 dark:text-rose-400">{inspectError}</p>
            )}
          </div>
        )}

        {inputMode === 'playlist' && (
          <div className="mb-4 space-y-2 ng-enter">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1 flex items-center">
                <Link2 className="w-4 h-4 text-[var(--text-muted)] absolute left-4 pointer-events-none" />
                <input
                  type="url"
                  value={playlistUrl}
                  onChange={(e) => {
                    setPlaylistUrl(e.target.value);
                    setPlaylistError(null);
                  }}
                  placeholder="Paste a public YouTube playlist URL (?list=...)"
                  className="w-full pl-11 pr-4 py-2.5 rounded-xl text-sm border hairline bg-[var(--bg-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleFetchPlaylist()}
                disabled={discoveringPlaylist || !playlistUrl.trim()}
                className="px-4 py-2.5 rounded-xl bg-[var(--bg-hover)] border hairline hover:border-indigo-500/40 text-xs font-semibold cursor-pointer disabled:opacity-40 flex items-center justify-center gap-1.5 transition shrink-0"
              >
                {discoveringPlaylist && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Load Queue</span>
              </button>
            </div>
            {playlistError && (
              <div className="text-xs text-rose-500 dark:text-rose-400">{playlistError}</div>
            )}
            <p className="text-[11px] text-[var(--text-muted)]">
              Playlists load into a saved queue below—nothing runs automatically until you click <strong className="text-[var(--text-body)]">Generate</strong> on a video.
            </p>
          </div>
        )}

        {inputMode === 'upload' && (
          <div className="mb-4 ng-enter">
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
              className="w-full py-7 px-4 rounded-xl border-2 border-dashed hairline hover:border-indigo-500/50 bg-[var(--bg-subtle)] flex flex-col items-center justify-center gap-2 transition cursor-pointer"
            >
              <Upload className="w-6 h-6 text-[var(--accent)]" />
              <span className="text-sm font-medium">
                {selectedFile ? (
                  <span className="text-[var(--emerald)]">Selected: {selectedFile.name}</span>
                ) : (
                  'Click to choose MP3, WAV, M4A, MP4, or WebM lecture recording'
                )}
              </span>
            </button>
          </div>
        )}

        {/* Video Length & Upload Limit Note */}
        <p className="mb-4 -mt-1.5 flex items-start sm:items-center gap-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 sm:mt-0 text-[var(--accent)]" />
          {inputMode === 'upload' ? (
            <span>
              Up to <strong className="font-semibold text-[var(--text-body)]">60 min</strong> and{' '}
              <strong className="font-semibold text-[var(--text-body)]">50 MB</strong> per file. Best accuracy in{' '}
              <strong className="font-semibold text-[var(--text-body)]">5–30 min</strong> clips.
            </span>
          ) : (
            <span>
              Up to <strong className="font-semibold text-[var(--text-body)]">60 min</strong> per video. Best detail in{' '}
              <strong className="font-semibold text-[var(--text-body)]">5–10 min</strong> (code/board) or{' '}
              <strong className="font-semibold text-[var(--text-body)]">10–30 min</strong> — use{' '}
              <button
                type="button"
                onClick={() => setShowAdvanced(true)}
                className="font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                Advanced → Time range
              </button>{' '}
              for longer lectures.
            </span>
          )}
        </p>

        {/* Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <select
                aria-label="Output language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageMode)}
                className="text-xs font-medium bg-[var(--bg-subtle)] border hairline rounded-xl pl-3 pr-7 py-2 appearance-none cursor-pointer outline-none focus:border-indigo-500 text-[var(--text-primary)]"
              >
                <option value="english">English</option>
                <option value="hinglish">Hinglish</option>
                <option value="bilingual">Hinglish + English</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] absolute right-2 top-2.5 pointer-events-none" />
            </div>

            <div className="relative">
              <select
                aria-label="Study note format"
                value={style}
                onChange={(e) => setStyle(e.target.value as StudyStyleMode)}
                className="text-xs font-medium bg-[var(--bg-subtle)] border hairline rounded-xl pl-3 pr-7 py-2 appearance-none cursor-pointer outline-none focus:border-indigo-500 text-[var(--text-primary)]"
              >
                <option value="detailed">Detailed Study Notes</option>
                <option value="cheatsheet">Quick Cheat Sheet</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] absolute right-2 top-2.5 pointer-events-none" />
            </div>

            <button
              type="button"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced((v) => !v)}
              className="text-xs font-medium text-[var(--text-body)] hover:text-[var(--text-primary)] px-3 py-2 rounded-xl hover:bg-[var(--bg-hover)] flex items-center gap-1.5 transition cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Advanced</span>
              {showAdvanced ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            </button>
          </div>

          <button
            type="submit"
            disabled={submitDisabled}
            className="px-5 py-2.5 rounded-xl ng-generate-gradient hover:brightness-110 active:scale-[0.99] disabled:opacity-40 text-white text-xs sm:text-sm font-semibold shadow-lg shadow-indigo-500/25 flex items-center gap-2 transition cursor-pointer"
          >
            {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>
              {inputMode === 'playlist'
                ? 'Load Playlist Queue'
                : 'Generate Notes'}
            </span>
          </button>
        </div>

        {/* Expandable Advanced Drawer */}
        {showAdvanced && (
          <div className="ng-enter mt-4 pt-4 border-t hairline grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                Subject / Course
              </label>
              <input
                type="text"
                value={subjectHint}
                onChange={(e) => setSubjectHint(e.target.value)}
                placeholder="Auto-detected if blank"
                className="w-full bg-[var(--bg-subtle)] border hairline focus:border-indigo-500 rounded-xl px-3 py-2 outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>

            <div>
              <label className="block font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                Save to Folder
              </label>
              <select
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                className="w-full bg-[var(--bg-subtle)] border hairline focus:border-indigo-500 rounded-xl px-3 py-2 outline-none text-[var(--text-primary)]"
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
                <label className="block font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Timeline Range
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={timelineMode}
                    onChange={(e) => setTimelineMode(e.target.value as 'full' | 'custom')}
                    className="bg-[var(--bg-subtle)] border hairline focus:border-indigo-500 rounded-xl px-2.5 py-2 outline-none text-[var(--text-primary)]"
                  >
                    <option value="full">Full video</option>
                    <option value="custom">Custom</option>
                  </select>
                  {timelineMode === 'custom' && (
                    <>
                      <input
                        type="text"
                        aria-label="Start time"
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        placeholder="00:00"
                        className="w-16 bg-[var(--bg-subtle)] border hairline rounded-xl px-2 py-2 font-mono text-center text-[var(--text-primary)]"
                      />
                      <span className="text-[var(--text-muted)]">–</span>
                      <input
                        type="text"
                        aria-label="End time"
                        value={endTime}
                        onChange={(e) => setEndTime(e.target.value)}
                        placeholder="15:00"
                        className="w-16 bg-[var(--bg-subtle)] border hairline rounded-xl px-2 py-2 font-mono text-center text-[var(--text-primary)]"
                      />
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </form>

      {/* Saved Manual Study Queue (Playlist or Long-Video Parts) */}
      {queue && (
        <StudyQueueCard
          queue={queue}
          savedPlaylistBack={savedPlaylistBack}
          startedPartKeys={startedPartKeys}
          recentChats={recentChats}
          isSubmitting={isSubmitting}
          onChangeSliceMinutes={(mins) =>
            setQueue((prev) => (prev && prev.kind === 'parts' ? { ...prev, sliceMinutes: mins } : prev))
          }
          onSplitPlaylistVideo={handleSplitPlaylistVideo}
          onBackToPlaylist={() => {
            if (savedPlaylistBack) setQueue(savedPlaylistBack);
          }}
          onGenerateVideo={handleGeneratePlaylistVideo}
          onGeneratePart={handleGeneratePart}
          onOpenChat={onSelectChat}
          onClearQueue={() => {
            setQueue(null);
            setSavedPlaylistBack(null);
          }}
        />
      )}

      {/* Metrics Strip */}
      {recentChats.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-10">
          <div className="elevated-card rounded-2xl p-4">
            <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              Lectures Studied
            </div>
            <div className="font-display text-2xl font-bold mt-1 tabular-nums">{metrics.lectures}</div>
          </div>
          <div className="elevated-card rounded-2xl p-4">
            <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              Chapters Understood
            </div>
            <div className="font-display text-2xl font-bold mt-1 tabular-nums">
              {metrics.understood}{metrics.totalChapters > 0 ? ` / ${metrics.totalChapters}` : ''}
            </div>
          </div>
          <div className="elevated-card rounded-2xl p-4">
            <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              Recall Accuracy
            </div>
            <div className="font-display text-2xl font-bold mt-1 tabular-nums">
              {metrics.accuracy === null ? '—' : `${metrics.accuracy}%`}
            </div>
          </div>
        </div>
      )}

      {/* Continue Learning */}
      {continueLearning.length > 0 && (
        <section className="space-y-4 mb-10">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold tracking-tight">Continue Learning</h2>
            <span className="font-mono text-xs text-[var(--text-muted)]">
              {continueLearning.length} {continueLearning.length === 1 ? 'lecture' : 'lectures'}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {continueLearning.slice(0, 3).map((chat, idx) => {
              const done = chat.progress?.understood_chapters?.length || 0;
              const total = Math.max(done, chat.coverage_report?.chaptersCovered || 1);
              const pct = Math.round((done / total) * 100);
              const accent = SUBJECT_BADGES[idx % SUBJECT_BADGES.length];
              return (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => onSelectChat(chat.id)}
                  className="elevated-card rounded-2xl p-5 text-left cursor-pointer hover:-translate-y-1 hover:border-indigo-500/40 transition-all flex flex-col justify-between min-h-[164px]"
                >
                  <div>
                    <span className={`font-mono text-[10px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full border ${accent.cls}`}>
                      {chat.subject || 'Lecture'}
                    </span>
                    <h3 className="font-display text-base font-bold leading-snug mt-3 line-clamp-2">
                      {getChatTitle(chat)}
                    </h3>
                  </div>
                  <div className="pt-4 mt-2">
                    <div className="h-1.5 w-full rounded-full bg-[var(--bg-hover)] overflow-hidden mb-2">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${pct}%`, background: '#10B981' }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className="text-[var(--text-muted)]">{done}/{total} chapters</span>
                      <span className="font-semibold text-[var(--accent)]">Resume &rarr;</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Subject Folders */}
      {folders.length > 0 && (
        <section className="space-y-3 mb-10">
          <h2 className="font-display text-xl font-bold tracking-tight">Subject Folders</h2>
          <div className="flex flex-wrap gap-2.5">
            {folders.map((folder) => (
              <button
                key={folder.id}
                type="button"
                onClick={() => onSelectFolderFilter(folder.id)}
                className="px-3.5 py-2 rounded-xl border hairline bg-[var(--bg-card)] hover:border-indigo-500/40 text-xs font-medium flex items-center gap-2 cursor-pointer transition"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>{folder.name}</span>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  {folder.chat_count || 0}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Recent Notes */}
      {recentChats.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold tracking-tight">Recent Notes</h2>
            <span className="font-mono text-xs text-[var(--text-muted)]">
              {recentChats.length} total
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {recentChats.slice(0, 6).map((chat) => (
              <button
                key={chat.id}
                type="button"
                onClick={() => onSelectChat(chat.id)}
                className="elevated-card text-left p-5 rounded-2xl hover:-translate-y-0.5 hover:border-indigo-500/40 transition-all cursor-pointer flex flex-col justify-between min-h-[124px]"
              >
                <div>
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                    {chat.subject || 'General'}
                  </div>
                  <div className="font-display text-sm font-bold line-clamp-2 mt-1.5">
                    {getChatTitle(chat)}
                  </div>
                </div>
                <div className="flex items-center justify-between font-mono text-[11px] text-[var(--text-muted)] mt-4">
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
