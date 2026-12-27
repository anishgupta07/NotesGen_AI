import { ChatDetail, ChatMessage, ChatSummary, ContentBlock, NotesFontMode, ThemeMode } from '../types';
import { WebDiagram } from '../utils/webDiagrams';
import { API_BASE, InvalidSession, apiRequest, getAuthHeaders, parseError, readSseEvents } from './client';

export function fetchChats(query?: string): Promise<ChatSummary[]> {
  const path = query ? `/chats?q=${encodeURIComponent(query)}` : '/chats';
  return apiRequest<ChatSummary[]>(path, {}, 'Failed to load library');
}

export function fetchChatById(chatId: string, signal?: AbortSignal): Promise<ChatDetail> {
  return apiRequest<ChatDetail>(`/chats/${chatId}`, { signal }, 'Failed to load lecture');
}

export function updateChatSession(
  chatId: string,
  payload: {
    title?: string;
    subject?: string;
    folder_id?: string | null;
    last_chapter_id?: string;
    progress?: { understood_chapters: string[] };
  }
): Promise<ChatDetail> {
  return apiRequest<ChatDetail>(
    `/chats/${chatId}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    'Failed to update lecture'
  );
}

export async function deleteChatSession(chatId: string): Promise<void> {
  await apiRequest(`/chats/${chatId}`, { method: 'DELETE' }, 'Failed to delete lecture');
}

export async function sendChatMessage(
  chatId: string,
  question: string,
  onDelta: (text: string) => void,
  signal: AbortSignal,
  options?: { imageBase64?: string; chapterTitle?: string }
): Promise<{ user_message: ChatMessage; assistant_message: ChatMessage }> {
  const payload: Record<string, string> = { question };
  if (options?.imageBase64) payload.image_base64 = options.imageBase64;
  if (options?.chapterTitle) payload.chapter_title = options.chapterTitle;

  const res = await fetch(`${API_BASE}/chats/${chatId}/chat`, {
    method: 'POST',
    headers: { ...getAuthHeaders(), Accept: 'text/event-stream' },
    signal,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const message = await parseError(res, 'Failed to send question');
    throw res.status === 401 ? new InvalidSession(message) : new Error(message);
  }
  if (!res.headers.get('content-type')?.includes('text/event-stream')) return res.json();
  if (!res.body) throw new Error('The tutor did not start a response.');

  let result: { user_message: ChatMessage; assistant_message: ChatMessage } | undefined;
  let streamError: Error | undefined;
  await readSseEvents<Record<string, unknown>>(
    res,
    (event) => {
      if (event.type === 'delta' && typeof event.text === 'string') {
        onDelta(event.text);
      } else if (event.type === 'error') {
        streamError = new Error(typeof event.message === 'string' ? event.message : 'Answer interrupted.');
        return true;
      } else if (event.type === 'done') {
        result = event as unknown as { user_message: ChatMessage; assistant_message: ChatMessage };
        return true;
      }
    },
    signal
  );
  if (streamError) throw streamError;
  if (!result) throw new Error('Answer interrupted. Please try again.');
  return result;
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
  try {
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function generateFlow(
  chatId: string,
  conceptId: string,
  index?: number
): Promise<ContentBlock[]> {
  const data = await apiRequest<{ blocks: ContentBlock[] }>(
    `/chats/${chatId}/flow`,
    { method: 'POST', body: JSON.stringify({ concept_id: conceptId, index }) },
    'Could not generate a flow diagram.'
  );
  return data.blocks;
}

export async function saveNoteDiagram(
  chatId: string,
  conceptId: string,
  diagram: WebDiagram | null
): Promise<void> {
  await apiRequest(
    `/chats/${chatId}/diagram`,
    { method: 'PUT', body: JSON.stringify({ concept_id: conceptId, diagram }) },
    'Could not save the diagram. Please retry.'
  );
}
