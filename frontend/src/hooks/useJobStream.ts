import { useEffect, useRef, useState } from 'react';
import {
  cancelJob,
  fetchJob,
  fetchUserJobs,
  getToken,
  resumeJob,
  startPlaylistQueue,
  startUploadJob,
  startYouTubeJob,
  subscribeToJobProgress,
} from '../api';
import { GenerationJob, LanguageMode, StudyStyleMode, User } from '../types';

const TERMINAL_JOB_STATUSES = ['COMPLETED', 'FAILED', 'CANCELLED', 'PARTIALLY_COMPLETED'];

function errorMessageOf(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

interface Options {
  currentUser: User | null;
  showLogin: (notice?: string) => void;
  setErrorMessage: (msg: string | null) => void;
  setSessionError: (flag: boolean) => void;
  refreshWorkspaceData: () => Promise<void>;
  onJobCompleted: (chatId: string) => Promise<void>;
  onClearActiveChat: () => void;
}

export function useJobStream({
  currentUser,
  showLogin,
  setErrorMessage,
  setSessionError,
  refreshWorkspaceData,
  onJobCompleted,
  onClearActiveChat,
}: Options) {
  const [activeJob, setActiveJob] = useState<GenerationJob | null>(null);
  const [interrupted, setInterrupted] = useState<GenerationJob[]>([]);
  const [isSubmittingJob, setIsSubmittingJob] = useState(false);
  const [isResumingJob, setIsResumingJob] = useState(false);
  const resumingRef = useRef(false);
  const unsubJobRef = useRef<(() => void) | null>(null);

  useEffect(() => () => {
    unsubJobRef.current?.();
  }, []);

  const syncLoadedJobs = (jobs: GenerationJob[], autoAttachRunning = true) => {
    setInterrupted(jobs.filter((j) => j.status === 'PARTIALLY_COMPLETED'));
    if (!autoAttachRunning) return;
    const running = jobs.find((j) => !TERMINAL_JOB_STATUSES.includes(j.status));
    if (running) attachJobStream(running);
  };

  const attachJobStream = (job: GenerationJob) => {
    const sessionToken = getToken();
    unsubJobRef.current?.();
    setActiveJob(job);
    onClearActiveChat();

    unsubJobRef.current = subscribeToJobProgress(
      job.id,
      async (updated) => {
        if (sessionToken !== getToken()) return;
        setActiveJob(updated);
        if (updated.status === 'PARTIALLY_COMPLETED') {
          setInterrupted((items) => [updated, ...items.filter((item) => item.id !== updated.id)]);
        }
        if (updated.status === 'COMPLETED' && updated.chat_id) {
          try {
            const [, jobs] = await Promise.all([refreshWorkspaceData(), fetchUserJobs()]);
            if (getToken() !== sessionToken) return;
            await onJobCompleted(updated.chat_id);
            if (getToken() !== sessionToken) return;
            setActiveJob(null);
            // Keep the freshly opened lecture on screen instead of hijacking back to another queued job.
            syncLoadedJobs(jobs, false);
          } catch {
            if (getToken() === sessionToken) setSessionError(true);
          }
        }
      },
      (err) => {
        if (sessionToken === getToken()) setErrorMessage(err.message);
      }
    );
  };

  const runJobSubmit = async (submit: () => Promise<GenerationJob>, fallback: string) => {
    if (!currentUser) {
      showLogin();
      return;
    }
    try {
      setIsSubmittingJob(true);
      setErrorMessage(null);
      attachJobStream(await submit());
    } catch (err: unknown) {
      setErrorMessage(errorMessageOf(err, fallback));
    } finally {
      setIsSubmittingJob(false);
    }
  };

  const resetJobs = () => {
    unsubJobRef.current?.();
    setActiveJob(null);
    setInterrupted([]);
  };

  const detachStream = () => {
    unsubJobRef.current?.();
    setActiveJob(null);
  };

  const handleStartYouTube = (payload: Parameters<typeof startYouTubeJob>[0]) =>
    runJobSubmit(() => startYouTubeJob(payload), 'Could not start note generation');

  const handleStartPlaylistQueue = (payload: {
    urls: string[];
    language: LanguageMode;
    style: StudyStyleMode;
    subject_hint?: string;
    folder_id?: string;
  }) =>
    runJobSubmit(async () => {
      const res = await startPlaylistQueue(payload);
      if (res.skipped_due_to_quota.length > 0) {
        setErrorMessage(
          `Queued ${res.accepted_urls.length} lecture(s) within today's quota. ${res.skipped_due_to_quota.length} skipped due to daily limit.`
        );
      }
      return res.started_job;
    }, 'Failed to queue playlist');

  const handleStartUpload = (
    file: File,
    language: LanguageMode,
    style: StudyStyleMode,
    subjectHint?: string,
    folderId?: string
  ) =>
    runJobSubmit(
      () => startUploadJob(file, language, style, subjectHint, folderId),
      'Failed to upload lecture file'
    );

  const handleResumeJob = async () => {
    if (!activeJob || resumingRef.current) return;
    const jobId = activeJob.id;
    const sessionToken = getToken();
    resumingRef.current = true;
    setIsResumingJob(true);
    setErrorMessage(null);
    try {
      const resumed = await resumeJob(jobId);
      if (getToken() !== sessionToken) return;
      setInterrupted((items) => items.filter((item) => item.id !== resumed.id));
      attachJobStream(resumed);
    } catch (err: unknown) {
      if (getToken() !== sessionToken) return;
      // Sync stale UI state from the server so the user isn't stuck on an outdated Resume card.
      try {
        const fresh = await fetchJob(jobId);
        if (getToken() !== sessionToken) return;
        if (!TERMINAL_JOB_STATUSES.includes(fresh.status)) {
          attachJobStream(fresh);
          return;
        }
        setActiveJob(fresh);
        if (fresh.status !== 'PARTIALLY_COMPLETED') {
          setInterrupted((items) => items.filter((item) => item.id !== fresh.id));
        }
      } catch {
        // Keep the original resume error below.
      }
      setErrorMessage(errorMessageOf(err, 'Could not resume lecture'));
    } finally {
      resumingRef.current = false;
      setIsResumingJob(false);
    }
  };

  const handleCancelJob = async () => {
    if (!activeJob) return;
    const jobId = activeJob.id;
    const sessionToken = getToken();
    try {
      const cancelled = await cancelJob(jobId);
      if (getToken() !== sessionToken) return;
      setActiveJob((prev) => (prev?.id === jobId ? cancelled : prev));
    } catch (err: unknown) {
      if (getToken() === sessionToken) setErrorMessage(errorMessageOf(err, 'Failed to cancel job'));
    }
  };

  return {
    activeJob,
    interrupted,
    isSubmittingJob,
    isResumingJob,
    attachJobStream,
    syncLoadedJobs,
    resetJobs,
    detachStream,
    handleStartYouTube,
    handleStartPlaylistQueue,
    handleStartUpload,
    handleResumeJob,
    handleCancelJob,
  };
}
