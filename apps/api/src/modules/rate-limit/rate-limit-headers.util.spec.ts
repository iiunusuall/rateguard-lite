import { applyRateLimitHeaders } from './rate-limit-headers.util';
import type { RateLimitDecision } from './rate-limit.types';

describe('applyRateLimitHeaders', () => {
  it('sets legacy and IETF headers without Redis key material', () => {
    const headers = new Map<string, string>();
    const response = {
      setHeader: (name: string, value: string) => {
        headers.set(name.toLowerCase(), String(value));
      },
    };

    const decision: RateLimitDecision = {
      allowed: false,
      minuteLimit: 60,
      minuteRemaining: 0,
      minuteUsed: 60,
      dayLimit: 1000,
      dayRemaining: 900,
      dayUsed: 100,
      shortWindowSeconds: 60,
      longWindowSeconds: 86400,
      policyId: 'pol-1',
      source: 'api_key_policy',
      windows: [
        {
          id: 'short',
          limit: 60,
          used: 60,
          remaining: 0,
          windowSeconds: 60,
          resetSeconds: 12,
        },
      ],
      primaryLimit: 60,
      primaryRemaining: 0,
      primaryResetSeconds: 12,
      retryAfterSeconds: 12,
      deniedBy: 'minute',
      deniedWindowId: 'short',
    };

    applyRateLimitHeaders(response as never, decision);

    expect(headers.get('x-ratelimit-limit-minute')).toBe('60');
    expect(headers.get('ratelimit-limit')).toBe('60');
    expect(headers.get('ratelimit-remaining')).toBe('0');
    expect(headers.get('ratelimit-reset')).toBe('12');
    expect(headers.get('retry-after')).toBe('12');
    expect(headers.get('x-ratelimit-policy-id')).toBe('pol-1');
    expect(JSON.stringify([...headers.entries()])).not.toMatch(/rl:s:|redis/i);
  });
});
