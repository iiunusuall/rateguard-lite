import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api';
import { classifyErrorPanel, retryErrorPanel } from './error-panel-state';

const initial = { data: undefined, error: null, isError: false };
const empty = { items: [] };
const cached = { items: [{ category: 'UPSTREAM_ERROR', count: 42 }] };
const http = (status: number) => new ApiError(status, null, 'Fixture failure');

describe('classifyErrorPanel', () => {
  it('distinguishes initial loading from a successfully loaded empty result', () => {
    expect(classifyErrorPanel(initial)).toBe('loading');
    expect(classifyErrorPanel({ ...initial, data: empty })).toBe('ready');
  });

  it.each([401, 403])('suppresses cached data on HTTP %i', (status) => {
    expect(classifyErrorPanel({ data: cached, error: http(status), isError: true })).toBe('forbidden');
  });

  it('distinguishes unavailable analytics from a generic error', () => {
    expect(classifyErrorPanel({ ...initial, error: http(503), isError: true })).toBe('unavailable');
    expect(classifyErrorPanel({ ...initial, error: http(500), isError: true })).toBe('error');
  });

  it.each([http(500), http(503), new TypeError('Fixture network failure')])(
    'marks last-loaded data stale on a transient failure: %s',
    (error) => {
      expect(classifyErrorPanel({ data: cached, error, isError: true })).toBe('stale');
    },
  );

  it('does not present old data as current after a non-transient failure', () => {
    expect(classifyErrorPanel({ data: cached, error: http(404), isError: true })).toBe('error');
  });
});

describe('retryErrorPanel', () => {
  it.each([400, 401, 403, 404, 429])('does not automatically retry HTTP %i', (status) => {
    expect(retryErrorPanel(0, http(status))).toBe(false);
  });

  it('retries a transient failure once', () => {
    expect(retryErrorPanel(0, http(500))).toBe(true);
    expect(retryErrorPanel(0, new TypeError('Fixture network failure'))).toBe(true);
    expect(retryErrorPanel(1, http(500))).toBe(false);
  });
});
