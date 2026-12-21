export const API_BASE = '/api';

export function getToken(): string | null {
  return localStorage.getItem('notesgen_token');
}

export function setToken(token: string): void {
  localStorage.setItem('notesgen_token', token);
}

export function removeToken(): void {
  localStorage.removeItem('notesgen_token');
}

export function getAuthHeaders(isJson = true): HeadersInit {
  const headers: Record<string, string> = {};
  if (isJson) headers['Content-Type'] = 'application/json';
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

export async function parseError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    return data.detail || fallback;
  } catch {
    const text = await res.text().catch(() => '');
    return text.slice(0, 180) || fallback;
  }
}

export class InvalidSession extends Error {}

export class HttpError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { json?: boolean; auth?: boolean } = {},
  fallback = 'Request failed'
): Promise<T> {
  const { json = true, auth = true, headers, ...init } = options;
  const baseHeaders: Record<string, string> = {};
  if (json && init.body !== undefined) baseHeaders['Content-Type'] = 'application/json';
  if (auth) {
    const token = getToken();
    if (token) baseHeaders['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { ...baseHeaders, ...(headers as Record<string, string> | undefined) },
  });
  if (!res.ok) {
    const message = await parseError(res, fallback);
    if (auth && res.status === 401) throw new InvalidSession(message);
    throw new HttpError(message, res.status);
  }
  return res.json() as Promise<T>;
}

export async function readSseEvents<T>(
  res: Response,
  onEvent: (payload: T) => boolean | void,
  signal?: AbortSignal
): Promise<void> {
  if (!res.body) return;
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  try {
    while (!signal?.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        let payload: T;
        try {
          payload = JSON.parse(line.slice(5)) as T;
        } catch {
          continue;
        }
        if (onEvent(payload) === true) return;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
