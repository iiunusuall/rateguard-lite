import { RateLimitService } from './rate-limit.service';
import { RedisService } from '../../redis/redis.service';
import { ApiKey, ApiKeyStatus } from '@prisma/client';
import { FIXED_WINDOW_LUA } from './fixed-window.lua';

describe('RateLimitService', () => {
  let service: RateLimitService;
  let redis: jest.Mocked<Pick<RedisService, 'eval' | 'get'>>;

  const apiKey: ApiKey = {
    id: 'key-1',
    userId: 'user-1',
    name: 'test',
    keyPrefix: 'rg_live_abcd',
    keyHash: 'hash',
    status: ApiKeyStatus.ACTIVE,
    requestsPerMinute: 2,
    requestsPerDay: 5,
    expiresAt: null,
    lastUsedAt: null,
    revokedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    redis = {
      eval: jest.fn(),
      get: jest.fn(),
    };
    service = new RateLimitService(redis as unknown as RedisService);
  });

  it('allows requests under the limit via Lua', async () => {
    redis.eval.mockResolvedValue([1, 1, 1, '', 0]);

    const decision = await service.consume(apiKey);

    expect(decision.allowed).toBe(true);
    expect(decision.minuteRemaining).toBe(1);
    expect(decision.dayRemaining).toBe(4);
    expect(redis.eval).toHaveBeenCalledWith(
      FIXED_WINDOW_LUA,
      expect.arrayContaining([
        expect.stringContaining('rl:min:key-1:'),
        expect.stringContaining('rl:day:key-1:'),
      ]),
      [2, 5, 120, 60 * 60 * 26],
    );
  });

  it('blocks when minute limit is exceeded without counting as used beyond limit', async () => {
    redis.eval.mockResolvedValue([0, 2, 1, 'minute', 30]);

    const decision = await service.consume(apiKey);

    expect(decision.allowed).toBe(false);
    expect(decision.deniedBy).toBe('minute');
    expect(decision.retryAfterSeconds).toBe(30);
    expect(decision.minuteRemaining).toBe(0);
    expect(decision.minuteUsed).toBe(2);
  });

  it('blocks when day limit is exceeded', async () => {
    redis.eval.mockResolvedValue([0, 1, 5, 'day', 1200]);

    const decision = await service.consume(apiKey);

    expect(decision.allowed).toBe(false);
    expect(decision.deniedBy).toBe('day');
    expect(decision.retryAfterSeconds).toBe(1200);
  });

  it('peeks current usage without calling Lua/eval', async () => {
    redis.get.mockResolvedValueOnce('1').mockResolvedValueOnce('2');

    const usage = await service.peek(apiKey);

    expect(redis.eval).not.toHaveBeenCalled();
    expect(usage.minuteUsed).toBe(1);
    expect(usage.dayUsed).toBe(2);
    expect(usage.minuteRemaining).toBe(1);
  });

  it('formats UTC calendar day and minute fixed-window buckets', () => {
    const now = new Date(Date.UTC(2026, 2, 22, 15, 7, 30));
    expect(service.formatUtc('day', now)).toBe('20260322');
    expect(service.formatUtc('minute', now)).toBe('202603221507');
  });

  it('simulates concurrent fixed-window consumption without overshoot', async () => {
    const store = new Map<string, number>();
    const limit = 3;
    let chain = Promise.resolve();

    // Serialize mock Lua execution to mimic Redis single-threaded atomicity.
    redis.eval.mockImplementation(async (_script, keys) => {
      const run = async () => {
        const minuteKey = keys[0];
        const dayKey = keys[1];
        const minuteCount = store.get(minuteKey) ?? 0;
        const dayCount = store.get(dayKey) ?? 0;
        if (minuteCount >= limit) {
          return [0, minuteCount, dayCount, 'minute', 20];
        }
        const nextMinute = minuteCount + 1;
        const nextDay = dayCount + 1;
        store.set(minuteKey, nextMinute);
        store.set(dayKey, nextDay);
        return [1, nextMinute, nextDay, '', 0];
      };

      const resultPromise = chain.then(run);
      chain = resultPromise.then(
        () => undefined,
        () => undefined,
      );
      return resultPromise;
    });

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        service.consume({ ...apiKey, requestsPerMinute: limit }),
      ),
    );

    const allowed = results.filter((r) => r.allowed).length;
    const denied = results.filter((r) => !r.allowed).length;
    const minuteUsed = [...store.values()][0];

    expect(allowed).toBe(limit);
    expect(denied).toBe(10 - limit);
    expect(minuteUsed).toBe(limit);
  });
});

