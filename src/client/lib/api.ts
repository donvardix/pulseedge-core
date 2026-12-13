import { t } from '../i18n';
import { getBasePath } from './runtime';

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const basePath = getBasePath();
  if (!basePath) {
    return path;
  }
  if (path === basePath || path.startsWith(`${basePath}/`)) {
    return path;
  }
  return `${basePath}${path.startsWith('/') ? path : `/${path}`}`;
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  const hasBody = init.body !== undefined && init.body !== null;
  if (hasBody && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(resolveApiUrl(path), {
    ...init,
    headers,
    // Never pass `{}` on bodyless POST requests (Vite/Miniflare undici 401 bug)
    body: hasBody ? init.body : undefined,
    credentials: 'include',
  });

  if (!res.ok) {
    let errorMessage = t('error.requestFailed', { status: res.status });
    let details: unknown;
    try {
      const data = (await res.json()) as { error?: string; details?: unknown };
      if (data.error) {
        errorMessage = data.error;
      }
      details = data.details;
    } catch {
      // Ignore non-JSON error body
    }
    throw new ApiError(errorMessage, res.status, details);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}
