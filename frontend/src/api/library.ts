import { Bookmark, Folder, PersonalNote, PracticeAttempt } from '../types';
import { apiRequest } from './client';

export function fetchFolders(): Promise<Folder[]> {
  return apiRequest<Folder[]>('/folders', {}, 'Failed to load folders');
}

export function createFolderApi(name: string, subject?: string): Promise<Folder> {
  return apiRequest<Folder>(
    '/folders',
    { method: 'POST', body: JSON.stringify({ name, subject }) },
    'Failed to create folder'
  );
}

export function renameFolderApi(folderId: string, name: string): Promise<Folder> {
  return apiRequest<Folder>(
    `/folders/${folderId}`,
    { method: 'PATCH', body: JSON.stringify({ name }) },
    'Failed to rename folder'
  );
}

export async function deleteFolderApi(folderId: string): Promise<void> {
  await apiRequest(`/folders/${folderId}`, { method: 'DELETE' }, 'Failed to delete folder');
}

export function fetchBookmarks(chatId?: string): Promise<Bookmark[]> {
  const path = chatId ? `/bookmarks?chat_id=${encodeURIComponent(chatId)}` : '/bookmarks';
  return apiRequest<Bookmark[]>(path, {}, 'Failed to load bookmarks');
}

export function createBookmarkApi(payload: {
  chat_id: string;
  chapter_id?: string;
  concept_id?: string;
  title: string;
  note?: string;
  timestamp_sec?: number;
}): Promise<Bookmark> {
  return apiRequest<Bookmark>(
    '/bookmarks',
    { method: 'POST', body: JSON.stringify(payload) },
    'Failed to create bookmark'
  );
}

export async function deleteBookmarkApi(bookmarkId: string): Promise<void> {
  await apiRequest(`/bookmarks/${bookmarkId}`, { method: 'DELETE' }, 'Failed to delete bookmark');
}

export function savePersonalNoteApi(
  chatId: string,
  chapterId: string,
  content: string
): Promise<PersonalNote> {
  return apiRequest<PersonalNote>(
    `/chats/${chatId}/personal-notes`,
    { method: 'PUT', body: JSON.stringify({ chapter_id: chapterId, content }) },
    'Failed to save personal note'
  );
}

export function savePracticeAttemptApi(
  chatId: string,
  payload: {
    question_id: string;
    concept_id?: string;
    selected_answer?: string;
    is_correct: boolean;
    needs_revision: boolean;
  }
): Promise<PracticeAttempt> {
  return apiRequest<PracticeAttempt>(
    `/chats/${chatId}/practice/attempt`,
    { method: 'POST', body: JSON.stringify(payload) },
    'Failed to record practice attempt'
  );
}

export function fetchPracticeHistory(): Promise<PracticeAttempt[]> {
  return apiRequest<PracticeAttempt[]>('/practice/history', {}, 'Failed to load practice history');
}
