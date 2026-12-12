/** @vitest-environment happy-dom */
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('apiFetch credentials and URL joining', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it('includes credentials and uses a relative /v1 URL in production when unset', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_API_URL', undefined as unknown as string);

    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      text: async () => JSON.stringify({ ok: true }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { apiFetch, API_URL } = await import('./api');
    expect(API_URL).toBe('');

    await apiFetch<{ ok: boolean }>('/v1/auth/me');
    expect(fetchMock).toHaveBeenCalledWith(
      '/v1/auth/me',
      expect.objectContaining({
        credentials: 'include',
        method: 'GET',
      }),
    );
  });

  it('honors NEXT_PUBLIC_API_URL in production for self-hosted split hosts', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'https://api.example.com');

    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      text: async () => '{}',
    });
    vi.stubGlobal('fetch', fetchMock);

    const { apiFetch, API_URL } = await import('./api');
    expect(API_URL).toBe('https://api.example.com');

    await apiFetch('/v1/auth/me');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.com/v1/auth/me',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('targets the local Nest API in development by default', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_API_URL', undefined as unknown as string);

    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      text: async () => '{}',
    });
    vi.stubGlobal('fetch', fetchMock);

    const { apiFetch, API_URL } = await import('./api');
    expect(API_URL).toBe('http://localhost:3000');

    await apiFetch('/v1/auth/login', { method: 'POST', body: { a: 1 } });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/v1/auth/login',
      expect.objectContaining({
        credentials: 'include',
        method: 'POST',
      }),
    );
  });
});
