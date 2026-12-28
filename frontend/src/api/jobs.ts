import {
  GenerateNotesRequest,
  GenerationJob,
  LanguageMode,
  PlaylistDiscovery,
  StudyStyleMode,
} from '../types';
import type { VideoInspectResult } from '../utils/studyQueue';
import { API_BASE, HttpError, InvalidSession, apiRequest, getAuthHeaders, readSseEvents } from './client';

const TERMINAL_STATUSES = ['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'CANCELLED'];

export function inspectVideo(url: string): Promise<VideoInspectResult> {
  return apiRequest<VideoInspectResult>(
    '/videos/inspect',
    { method: 'POST', body: JSON.stringify({ url }) },
    'Failed to check video length'
  );
}

export function discoverPlaylist(url: string): Promise<PlaylistDiscovery> {
  return apiRequest<PlaylistDiscovery>(
    '/playlists/discover',
    { method: 'POST', body: JSON.stringify({ url }) },
    'Failed to inspect playlist'
  );
}

export function startYouTubeJob(payload: GenerateNotesRequest): Promise<GenerationJob> {
  return apiRequest<GenerationJob>(
    '/jobs/youtube',
    { method: 'POST', body: JSON.stringify(payload) },
    'Failed to start generation job'
  );
}

export function startPlaylistQueue(payload: {
  urls: string[];
  language: LanguageMode;
  style: StudyStyleMode;
  subject_hint?: string;
  folder_id?: string;
}): Promise<{
  started_job: GenerationJob;
  accepted_urls: string[];
  deferred_urls: string[];
  skipped_due_to_quota: string[];
}> {
  return apiRequest(
    '/jobs/playlist-queue',
    { method: 'POST', body: JSON.stringify(payload) },
    'Failed to queue playlist lectures'
  );
}

export function startUploadJob(
  file: File,
  language: LanguageMode,
  style: StudyStyleMode,
  subjectHint?: string,
  folderId?: string
): Promise<GenerationJob> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('language', language);
  formData.append('style', style);
  if (subjectHint) formData.append('subject_hint', subjectHint);
  if (folderId) formData.append('folder_id', folderId);

  return apiRequest<GenerationJob>(
    '/jobs/upload',
    { method: 'POST', json: false, body: formData },
    'Failed to upload lecture file'
  );
}

export function fetchUserJobs(): Promise<GenerationJob[]> {
  return apiRequest<GenerationJob[]>('/jobs', {}, 'Failed to load jobs');
}

export function fetchJob(jobId: string): Promise<GenerationJob> {
  return apiRequest<GenerationJob>(`/jobs/${jobId}`, {}, 'Failed to fetch job status');
}

export function resumeJob(jobId: string): Promise<GenerationJob> {
  return apiRequest<GenerationJob>(`/jobs/${jobId}/resume`, { method: 'POST' }, 'Could not resume lecture');
}

export function cancelJob(jobId: string): Promise<GenerationJob> {
  return apiRequest<GenerationJob>(`/jobs/${jobId}/cancel`, { method: 'POST' }, 'Failed to cancel job');
}

export function subscribeToJobProgress(
  jobId: string,
  onUpdate: (job: GenerationJob) => void,
  onError: (err: Error) => void
): () => void {
  const controller = new AbortController();
  let timer: number | undefined;
  let latest: GenerationJob | undefined;
  let pendingDraft: GenerationJob['draft'] | undefined;

  const publish = (job: GenerationJob) => {
    latest = pendingDraft !== undefined ? { ...job, draft: pendingDraft } : job;
    pendingDraft = undefined;
    if (controller.signal.aborted) return true;
    onUpdate(latest);
    return TERMINAL_STATUSES.includes(latest.status);
  };

  const poll = async () => {
    if (controller.signal.aborted) return;
    try {
      if (publish(await fetchJob(jobId))) return;
    } catch (error) {
      if (!controller.signal.aborted) onError(error as Error);
      if (error instanceof InvalidSession || (error instanceof HttpError && [403, 404].includes(error.status))) {
        return;
      }
    }
    if (!controller.signal.aborted) timer = window.setTimeout(poll, 1500);
  };

  const stream = async () => {
    try {
      const response = await fetch(`${API_BASE}/jobs/${jobId}/stream`, {
        headers: getAuthHeaders(false),
        signal: controller.signal,
      });
      if ([401, 403, 404].includes(response.status)) {
        const message = response.status === 401 ? 'Your session expired. Please log in again.' : 'Generation job not found.';
        if (!controller.signal.aborted) {
          onError(response.status === 401 ? new InvalidSession(message) : new HttpError(message, response.status));
        }
        return;
      }
      if (!response.ok || !response.body) return poll();

      let finished = false;
      await readSseEvents<Record<string, unknown>>(
        response,
        (payload) => {
          if (payload.event === 'draft') {
            const draft = payload.draft as GenerationJob['draft'];
            if (latest) publish({ ...latest, draft });
            else pendingDraft = draft;
            return;
          }
          if (publish(payload as unknown as GenerationJob)) {
            finished = true;
            controller.abort();
            return true;
          }
        },
        controller.signal
      );
      if (finished) return;
    } catch {
      // Proxies may close streams while a provider is working; fall back to polling.
    }
    if (!controller.signal.aborted) await poll();
  };

  void stream();
  return () => {
    controller.abort();
    window.clearTimeout(timer);
  };
}
