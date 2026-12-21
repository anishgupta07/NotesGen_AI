import { AuthResponse, NotesFontMode, ThemeMode, User, UserQuota } from '../types';
import { apiRequest, setToken } from './client';

export async function registerUser(name: string, email: string, password: string): Promise<AuthResponse> {
  const data = await apiRequest<AuthResponse>(
    '/auth/register',
    { method: 'POST', auth: false, body: JSON.stringify({ name, email, password }) },
    'Registration failed'
  );
  setToken(data.token);
  return data;
}

export async function loginUser(email: string, password: string): Promise<AuthResponse> {
  const data = await apiRequest<AuthResponse>(
    '/auth/login',
    { method: 'POST', auth: false, body: JSON.stringify({ email, password }) },
    'Login failed'
  );
  setToken(data.token);
  return data;
}

export function fetchCurrentUser(): Promise<User> {
  return apiRequest<User>('/auth/me', {}, 'Unable to reach your workspace.');
}

export function updateUserPreferences(prefs: {
  theme_preference?: ThemeMode;
  notes_font_preference?: NotesFontMode;
}): Promise<User> {
  return apiRequest<User>(
    '/auth/preferences',
    { method: 'PUT', body: JSON.stringify(prefs) },
    'Failed to update preferences'
  );
}

export function fetchQuota(): Promise<UserQuota> {
  return apiRequest<UserQuota>('/quota', {}, 'Failed to load quota');
}

export function requestReset(email: string) {
  return apiRequest<{ message: string }>('/auth/forgot-password', {
    method: 'POST', auth: false, body: JSON.stringify({ email }),
  }, 'Unable to request a reset link.');
}

export function resetPassword(token: string, password: string) {
  return apiRequest<{ message: string }>('/auth/reset-password', {
    method: 'POST', auth: false, body: JSON.stringify({ token, password }),
  }, 'Unable to update your password.');
}
