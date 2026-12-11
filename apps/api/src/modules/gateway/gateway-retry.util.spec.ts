import {
  computeRetryDelayMs,
  isIdempotentMethod,
  shouldRetryAttempt,
} from './gateway-retry.util';

describe('gateway-retry.util', () => {
  it('only treats safe methods as idempotent', () => {
    expect(isIdempotentMethod('GET')).toBe(true);
    expect(isIdempotentMethod('HEAD')).toBe(true);
    expect(isIdempotentMethod('OPTIONS')).toBe(true);
    expect(isIdempotentMethod('POST')).toBe(false);
    expect(isIdempotentMethod('PUT')).toBe(false);
    expect(isIdempotentMethod('PATCH')).toBe(false);
    expect(isIdempotentMethod('DELETE')).toBe(false);
  });

  it('retries transport failures for GET within attempt/elapsed budgets', () => {
    expect(
      shouldRetryAttempt({
        method: 'GET',
        attempt: 0,
        elapsedMs: 10,
        kind: 'transport',
      }),
    ).toBe(true);
    expect(
      shouldRetryAttempt({
        method: 'POST',
        attempt: 0,
        elapsedMs: 10,
        kind: 'transport',
      }),
    ).toBe(false);
    expect(
      shouldRetryAttempt({
        method: 'GET',
        attempt: 2,
        elapsedMs: 10,
        kind: 'transport',
      }),
    ).toBe(false);
  });

  it('retries only 502/503/504 status codes', () => {
    expect(
      shouldRetryAttempt({
        method: 'GET',
        attempt: 0,
        elapsedMs: 0,
        kind: 'status',
        statusCode: 503,
      }),
    ).toBe(true);
    expect(
      shouldRetryAttempt({
        method: 'GET',
        attempt: 0,
        elapsedMs: 0,
        kind: 'status',
        statusCode: 401,
      }),
    ).toBe(false);
  });

  it('applies exponential backoff with jitter bounds', () => {
    const delay = computeRetryDelayMs(2, {
      maxAttempts: 3,
      maxElapsedMs: 2000,
      baseDelayMs: 40,
      maxDelayMs: 400,
    }, () => 0.5);
    expect(delay).toBeGreaterThanOrEqual(40);
    expect(delay).toBeLessThanOrEqual(400);
  });
});
