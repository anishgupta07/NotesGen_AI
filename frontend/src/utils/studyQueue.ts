import type { ChatSummary, PlaylistVideoItem } from '../types';

export interface VideoPart {
  index: number;
  label: string;
  startSec: number;
  endSec: number;
  startTime: string;
  endTime: string;
  key: string;
}

export interface VideoInspectResult {
  video_id: string;
  canonical_url: string;
  title?: string | null;
  channel?: string | null;
  duration_seconds?: number | null;
  thumbnail_url?: string | null;
  public?: boolean;
}

export type StudyQueueState =
  | {
      kind: 'playlist';
      title: string;
      sourceUrl: string;
      videos: PlaylistVideoItem[];
      savedAt: string;
    }
  | {
      kind: 'parts';
      title: string;
      sourceUrl: string;
      videoId: string;
      durationSeconds: number;
      sliceMinutes: 10 | 15 | 20;
      savedAt: string;
    };

export const STUDY_QUEUE_KEY = 'notesgen_study_queue';
export const STARTED_PARTS_KEY = 'notesgen_started_parts';

export function extractYouTubeVideoId(url?: string | null): string | null {
  if (!url) return null;
  const match = url.match(/(?:v=|youtu\.be\/|shorts\/|live\/)([0-9A-Za-z_-]{11})/);
  return match ? match[1] : null;
}

export function formatClockTime(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Split a long lecture duration into consecutive parts suitable for NotesGen AI's 60-minute cap
 * and sharp 10-20 minute Gemini sampling windows.
 */
export function buildVideoParts(
  videoId: string,
  durationSeconds: number,
  sliceMinutes: 10 | 15 | 20 = 15
): VideoPart[] {
  const total = Math.max(0, Math.floor(durationSeconds));
  if (total <= 0) return [];
  const step = sliceMinutes * 60;
  const parts: VideoPart[] = [];
  let start = 0;

  while (start < total) {
    let end = Math.min(total, start + step);
    // Avoid a tiny orphan trailing clip under 60s when merging stays within the 60-min hard cap.
    if (total - end > 0 && total - end < 60 && total - start <= 3600) {
      end = total;
    }
    const index = parts.length + 1;
    const startTime = formatClockTime(start);
    const endTime = formatClockTime(end);
    parts.push({
      index,
      label: `Part ${index}`,
      startSec: start,
      endSec: end,
      startTime,
      endTime,
      key: `${videoId}:${start}-${end}`,
    });
    if (end >= total) break;
    start = end;
  }
  return parts;
}

export function findChatForVideo(chats: ChatSummary[], videoId: string | null): ChatSummary | undefined {
  if (!videoId) return undefined;
  return chats.find((c) => extractYouTubeVideoId(c.video_url) === videoId);
}
