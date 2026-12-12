import type { ApiErrorEnvelope } from '@rateguard/shared';
import { joinApiUrl, resolveBrowserApiBase } from './api-base';

const API_URL = resolveBrowserApiBase({
  nodeEnv: process.env.NODE_ENV,
  nextPublicApiUrl: process.env.NEXT_PUBLIC_API_URL,
});

export class ApiError extends Error {
  status: number;
  body: ApiErrorEnvelope | null;

  constructor(status: number, body: ApiErrorEnvelope | null, fallback: string) {
    const message =
      (typeof body?.message === 'string'
        ? body.message
        : Array.isArray(body?.message)
          ? body.message.join(', ')
          : null) ?? fallback;
    super(message);
    this.status = status;
    this.body = body;
  }
}

/** Raw server text for callers that branch on a known API phrase. Not for display. */
export function apiErrorDetail(error: ApiError): string {
  const message = error.body?.message;
  if (typeof message === 'string') return message;
  if (Array.isArray(message)) {
    return message.filter((item) => typeof item === 'string').join(', ');
  }
  return '';
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
};

export async function apiFetch<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const response = await fetch(joinApiUrl(API_URL, path), {
    method: options.method ?? (options.body ? 'POST' : 'GET'),
    credentials: 'include',
    headers: options.body
      ? { 'Content-Type': 'application/json', Accept: 'application/json' }
      : { Accept: 'application/json' },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const fallback =
      response.status === 409
        ? 'This email is already registered.'
        : response.status === 401
          ? 'Invalid credentials or session expired.'
          : response.status === 403
            ? 'You do not have permission for this action.'
            : response.status === 429
              ? 'Too many requests. Please wait and try again.'
              : response.status >= 500
                ? 'Server error. Please try again in a moment.'
                : `Request failed (${response.status})`;
    throw new ApiError(
      response.status,
      data as ApiErrorEnvelope | null,
      fallback,
    );
  }

  return data as T;
}

export { API_URL };
