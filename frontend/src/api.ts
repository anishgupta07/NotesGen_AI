import {
  AuthResponse,
  Bookmark,
  ChatDetail,
  ChatMessage,
  ChatSummary,
  Folder,
  GenerateNotesRequest,
  GenerationJob,
  LanguageMode,
  NotesFontMode,
  PersonalNote,
  PlaylistDiscovery,
  PracticeAttempt,
  StudyStyleMode,
  ThemeMode,
  User,
  UserQuota,
} from './types';

const API_BASE = '/api';

export function getToken(): string | null {
  return localStorage.getItem('notesgen_token');
}

export function setToken(token: string): void {
  localStorage.setItem('notesgen_token', token);
}

export function removeToken(): void {
  localStorage.removeItem('notesgen_token');
}

function getAuthHeaders(isJson = true): HeadersInit {
  const headers: Record<string, string> = {};
  if (isJson) headers['Content-Type'] = 'application/json';
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

async function parseError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    return data.detail || fallback;
  } catch {
    const text = await res.text().catch(() => '');
    return text.slice(0, 180) || fallback;
  }
}

// ─── Auth & Preferences ───────────────────────────────────────────────────────

export async function registerUser(name: string, email: string, password: string): Promise<AuthResponse> {
  const res = await fetch(`${API_BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password }),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Registration failed'));
  const data: AuthResponse = await res.json();
  setToken(data.token);
  return data;
}

export async function loginUser(email: string, password: string): Promise<AuthResponse> {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Login failed'));
  const data: AuthResponse = await res.json();
  setToken(data.token);
  return data;
}

export class InvalidSession extends Error {}

export async function fetchCurrentUser(): Promise<User> {
  const res = await fetch(`${API_BASE}/auth/me`, { headers: getAuthHeaders() });
  if (res.status === 401) {
    const message = await parseError(res, 'Your session expired. Please log in again.');
    throw new InvalidSession(message);
  }
  if (!res.ok) throw new Error('Unable to reach your workspace.');
  return res.json();
}

export async function updateUserPreferences(prefs: {
  theme_preference?: ThemeMode;
  notes_font_preference?: NotesFontMode;
}): Promise<User> {
  const res = await fetch(`${API_BASE}/auth/preferences`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(prefs),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to update preferences'));
  return res.json();
}

export async function fetchQuota(): Promise<UserQuota> {
  const res = await fetch(`${API_BASE}/quota`, { headers: getAuthHeaders() });
  if (!res.ok) throw new Error('Failed to load quota');
  return res.json();
}

// ─── Playlists & Jobs ─────────────────────────────────────────────────────────

export async function discoverPlaylist(url: string): Promise<PlaylistDiscovery> {
  const res = await fetch(`${API_BASE}/playlists/discover`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ url }),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to inspect playlist'));
  return res.json();
}

export async function startYouTubeJob(payload: GenerateNotesRequest): Promise<GenerationJob> {
  const res = await fetch(`${API_BASE}/jobs/youtube`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to start generation job'));
  return res.json();
}

export async function startPlaylistQueue(payload: {
  urls: string[];
  language: LanguageMode;
  style: StudyStyleMode;
  subject_hint?: string;
  folder_id?: string;
}): Promise<{ started_job: GenerationJob; accepted_urls: string[]; deferred_urls: string[]; skipped_due_to_quota: string[] }> {
  const res = await fetch(`${API_BASE}/jobs/playlist-queue`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to queue playlist lectures'));
  return res.json();
}

export async function startUploadJob(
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

  const res = await fetch(`${API_BASE}/jobs/upload`, {
    method: 'POST',
    headers: getAuthHeaders(false),
    body: formData,
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to upload lecture file'));
  return res.json();
}

export async function fetchUserJobs(): Promise<GenerationJob[]> {
  const res = await fetch(`${API_BASE}/jobs`, { headers: getAuthHeaders() });
  if (!res.ok) return [];
  return res.json();
}

export async function fetchJob(jobId: string): Promise<GenerationJob> {
  const res = await fetch(`${API_BASE}/jobs/${jobId}`, { headers: getAuthHeaders() });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to fetch job status'));
  return res.json();
}

export async function resumeJob(jobId: string): Promise<GenerationJob> {
  const res = await fetch(API_BASE + '/jobs/' + jobId + '/resume', {
    method: 'POST',
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Could not resume lecture'));
  return res.json();
}

export async function cancelJob(jobId: string): Promise<GenerationJob> {
  const res = await fetch(`${API_BASE}/jobs/${jobId}/cancel`, {
    method: 'POST',
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to cancel job'));
  return res.json();
}

export function subscribeToJobProgress(
  jobId: string,
  onUpdate: (job: GenerationJob) => void,
  onError: (err: Error) => void
): () => void {
  const controller = new AbortController();
  let timer: number | undefined;
  let latest: GenerationJob | undefined;
  const publish = (job: GenerationJob) => {
    latest = job;
    if (controller.signal.aborted) return true;
    onUpdate(job);
    return ['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'CANCELLED'].includes(job.status);
  };

  const poll = async () => {
    if (controller.signal.aborted) return;
    try {
      if (publish(await fetchJob(jobId))) return;
    } catch (error) {
      if (!controller.signal.aborted) onError(error as Error);
    }
    if (!controller.signal.aborted) timer = window.setTimeout(poll, 1500);
  };

  // Fetch streaming lets us authenticate without putting credentials in URLs.
  const stream = async () => {
    try {
      const response = await fetch(API_BASE + '/jobs/' + jobId + '/stream', {
        headers: getAuthHeaders(false), signal: controller.signal,
      });
      if (!response.ok || !response.body) return poll();
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      while (!controller.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const payload = JSON.parse(line.slice(5));
          if (payload.event === 'draft') {
            if (latest) publish({ ...latest, draft: payload.draft });
            continue;
          }
          if (publish(payload)) {
            controller.abort();
            return;
          }
        }
      }
    } catch {
      // Proxies may close streams while a provider is working.
    }
    if (!controller.signal.aborted) await poll();
  };
  void stream();
  return () => {
    controller.abort();
    window.clearTimeout(timer);
  };
}

// ─── Library, Folders, Bookmarks, Notes, Practice & RAG Chat ──────────────────

export async function fetchChats(query?: string): Promise<ChatSummary[]> {
  const url = query ? `${API_BASE}/chats?q=${encodeURIComponent(query)}` : `${API_BASE}/chats`;
  const res = await fetch(url, { headers: getAuthHeaders() });
  if (!res.ok) {
    if (res.status === 401) return [];
    throw new Error('Failed to load library');
  }
  return res.json();
}

export async function fetchChatById(chatId: string): Promise<ChatDetail> {
  const res = await fetch(`${API_BASE}/chats/${chatId}`, { headers: getAuthHeaders() });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to load lecture'));
  return res.json();
}

export async function updateChatSession(
  chatId: string,
  payload: {
    title?: string;
    subject?: string;
    folder_id?: string | null;
    last_chapter_id?: string;
    progress?: { understood_chapters: string[] };
  }
): Promise<ChatDetail> {
  const res = await fetch(`${API_BASE}/chats/${chatId}`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to update lecture'));
  return res.json();
}

export async function deleteChatSession(chatId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/chats/${chatId}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to delete lecture');
}

export async function fetchFolders(): Promise<Folder[]> {
  const res = await fetch(`${API_BASE}/folders`, { headers: getAuthHeaders() });
  if (!res.ok) return [];
  return res.json();
}

export async function createFolderApi(name: string, subject?: string): Promise<Folder> {
  const res = await fetch(`${API_BASE}/folders`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ name, subject }),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to create folder'));
  return res.json();
}

export async function renameFolderApi(folderId: string, name: string): Promise<Folder> {
  const res = await fetch(`${API_BASE}/folders/${folderId}`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to rename folder'));
  return res.json();
}

export async function deleteFolderApi(folderId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/folders/${folderId}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to delete folder'));
}

export async function fetchBookmarks(chatId?: string): Promise<Bookmark[]> {
  const url = chatId ? `${API_BASE}/bookmarks?chat_id=${encodeURIComponent(chatId)}` : `${API_BASE}/bookmarks`;
  const res = await fetch(url, { headers: getAuthHeaders() });
  if (!res.ok) return [];
  return res.json();
}

export async function createBookmarkApi(payload: {
  chat_id: string;
  chapter_id?: string;
  concept_id?: string;
  title: string;
  note?: string;
  timestamp_sec?: number;
}): Promise<Bookmark> {
  const res = await fetch(`${API_BASE}/bookmarks`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to create bookmark'));
  return res.json();
}

export async function deleteBookmarkApi(bookmarkId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/bookmarks/${bookmarkId}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to delete bookmark');
}

export async function savePersonalNoteApi(chatId: string, chapterId: string, content: string): Promise<PersonalNote> {
  const res = await fetch(`${API_BASE}/chats/${chatId}/personal-notes`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify({ chapter_id: chapterId, content }),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to save personal note'));
  return res.json();
}

export async function savePracticeAttemptApi(
  chatId: string,
  payload: {
    question_id: string;
    concept_id?: string;
    selected_answer?: string;
    is_correct: boolean;
    needs_revision: boolean;
  }
): Promise<PracticeAttempt> {
  const res = await fetch(`${API_BASE}/chats/${chatId}/practice/attempt`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to record practice attempt'));
  return res.json();
}

export async function fetchPracticeHistory(): Promise<PracticeAttempt[]> {
  const res = await fetch(`${API_BASE}/practice/history`, { headers: getAuthHeaders() });
  if (!res.ok) return [];
  return res.json();
}

export async function sendChatMessage(
  chatId: string,
  question: string,
  onDelta: (text: string) => void,
  signal: AbortSignal
): Promise<{ user_message: ChatMessage; assistant_message: ChatMessage }> {
  const res = await fetch(`${API_BASE}/chats/${chatId}/chat`, {
    method: 'POST',
    headers: { ...getAuthHeaders(), Accept: 'text/event-stream' },
    signal,
    body: JSON.stringify({ question }),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to send question'));
  if (!res.headers.get('content-type')?.includes('text/event-stream')) return res.json();
  if (!res.body) throw new Error('The tutor did not start a response.');
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) throw new Error('Answer interrupted. Please try again.');
      const lines = (pending + value).split('\n');
      pending = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const event = JSON.parse(line.slice(5));
        if (event.type === 'delta') onDelta(event.text);
        if (event.type === 'error') throw new Error(event.message);
        if (event.type === 'done') return event;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function downloadLecturePdf(
  chatId: string,
  filename: string,
  options: { theme: ThemeMode; style: NotesFontMode; mode: 'detailed' | 'revision'; chapterId?: string }
): Promise<void> {
  const params = new URLSearchParams({
    theme: options.theme,
    style: options.style,
    mode: options.mode,
  });
  if (options.chapterId) params.set('chapter_id', options.chapterId);

  const res = await fetch(`${API_BASE}/chats/${chatId}/export-pdf?${params.toString()}`, {
    headers: getAuthHeaders(false),
  });
  if (!res.ok) throw new Error(await parseError(res, 'Failed to generate PDF'));
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function generateFlow(chatId: string, conceptId: string, index?: number): Promise<import('./types').ContentBlock[]> {
  const response = await fetch(API_BASE + '/chats/' + chatId + '/flow', {
    method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ concept_id: conceptId, index }),
  });
  if (!response.ok) throw new Error(await parseError(response, 'Could not generate a flow diagram.'));
  return (await response.json()).blocks;
}

export async function saveNoteDiagram(chatId: string, conceptId: string, diagram: import('./utils/webDiagrams').WebDiagram | null) {
  const response = await fetch(API_BASE + '/chats/' + chatId + '/diagram', {
    method: 'PUT', headers: getAuthHeaders(), body: JSON.stringify({ concept_id: conceptId, diagram }),
  });
  if (!response.ok) throw new Error('Could not save the diagram. Please retry.');
}
