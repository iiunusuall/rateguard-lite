import { ConfigService } from '@nestjs/config';
import {
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { RateLimitService } from './rate-limit.service';
import { RedisService } from '../../redis/redis.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKey, ApiKeyStatus, RateLimitRuleScope } from '@prisma/client';
import { FIXED_WINDOW_LUA } from './fixed-window.lua';
import { MULTI_WINDOW_LUA } from './multi-window.lua';
import { resetPolicySchemaCacheForTests } from '../policies/policy-schema';
import { resetAdvancedRateLimitSchemaCacheForTests } from './advanced-schema';

describe('RateLimitService', () => {
  let service: RateLimitService;
  let redis: jest.Mocked<Pick<RedisService, 'eval' | 'get'>>;
  let prisma: {
    rateLimitPolicy: { findFirst: jest.Mock };
    rateLimitRule: { findMany: jest.Mock };
    $queryRawUnsafe: jest.Mock;
  };
  let configGet: jest.Mock;

  const apiKey: ApiKey = {
    id: 'key-1',
    userId: 'user-1',
    projectId: 'project-1',
    policyId: null,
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
    resetPolicySchemaCacheForTests();
    resetAdvancedRateLimitSchemaCacheForTests();
    redis = {
      eval: jest.fn(),
      get: jest.fn(),
    };
    prisma = {
      rateLimitPolicy: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      rateLimitRule: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $queryRawUnsafe: jest
        .fn()
        .mockRejectedValue(new Error('relation "RateLimitPolicy" does not exist')),
    };
    configGet = jest.fn((key: string) => {
      if (key === 'nodeEnv') return 'test';
      return undefined;
    });
    service = new RateLimitService(
      redis as unknown as RedisService,
      prisma as unknown as PrismaService,
      { get: configGet } as unknown as ConfigService,
    );
  });

  it('allows requests under the limit via Lua', async () => {
    redis.eval.mockResolvedValue([1, 1, 1, '', 0]);

    const decision = await service.consume(apiKey);

    expect(decision.allowed).toBe(true);
    expect(decision.minuteRemaining).toBe(1);
    expect(decision.dayRemaining).toBe(4);
    expect(decision.source).toBe('legacy');
    expect(decision.primaryLimit).toBeGreaterThan(0);
    expect(redis.eval).toHaveBeenCalledWith(
      FIXED_WINDOW_LUA,
      expect.arrayContaining([
        expect.stringContaining('rl:s:key-1:60:'),
        expect.stringContaining('rl:l:key-1:86400:'),
      ]),
      [2, 5, 120, 86400 + 3600],
    );
  });

  it('uses active API-key policy limits when bound', async () => {
    resetPolicySchemaCacheForTests();
    resetAdvancedRateLimitSchemaCacheForTests();
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce([]) // RateLimitPolicy table
      .mockResolvedValueOnce([]) // ApiKey.policyId
      .mockRejectedValueOnce(new Error('column "extraWindows" does not exist'));
    prisma.rateLimitPolicy.findFirst.mockResolvedValueOnce({
      id: 'pol-1',
      projectId: 'project-1',
      shortLimit: 3,
      shortWindowSeconds: 30,
      longLimit: 10,
      longWindowSeconds: 3600,
      status: 'ACTIVE',
      isDefault: false,
    });
    redis.eval.mockResolvedValue([1, 1, 1, '', 0]);

    const decision = await service.consume({
      ...apiKey,
      policyId: 'pol-1',
    });

    expect(decision.source).toBe('api_key_policy');
    expect(decision.policyId).toBe('pol-1');
    expect(decision.minuteLimit).toBe(3);
    expect(decision.shortWindowSeconds).toBe(30);
    expect(redis.eval).toHaveBeenCalledWith(
      FIXED_WINDOW_LUA,
      expect.arrayContaining([
        expect.stringContaining('rl:s:key-1:30:'),
        expect.stringContaining('rl:l:key-1:3600:'),
      ]),
      [3, 10, 90, 3600 + 3600],
    );
  });

  it('enforces multiple simultaneous windows via MULTI_WINDOW_LUA', async () => {
    resetPolicySchemaCacheForTests();
    resetAdvancedRateLimitSchemaCacheForTests();
    prisma.$queryRawUnsafe.mockResolvedValue([]);
    prisma.rateLimitPolicy.findFirst.mockResolvedValueOnce({
      id: 'pol-multi',
      projectId: 'project-1',
      shortLimit: 10,
      shortWindowSeconds: 60,
      longLimit: 100,
      longWindowSeconds: 3600,
      extraWindows: [{ name: 'hour', limit: 50, windowSeconds: 3600 }],
      burstLimit: 5,
      burstWindowSeconds: 1,
      quotaLimit: 1000,
      quotaPeriodSeconds: 86400,
      status: 'ACTIVE',
      isDefault: false,
    });
    // allowed, deniedIndex, retryAfter, used...
    redis.eval.mockResolvedValue([1, -1, 0, 1, 1, 1, 1, 1]);

    const decision = await service.consume(
      { ...apiKey, policyId: 'pol-multi' },
      { method: 'GET', path: '/v1/gateway/x', clientIp: '203.0.113.9' },
    );

    expect(decision.allowed).toBe(true);
    expect(decision.windows.length).toBeGreaterThanOrEqual(4);
    expect(redis.eval).toHaveBeenCalledWith(
      MULTI_WINDOW_LUA,
      expect.any(Array),
      expect.arrayContaining([expect.any(Number)]),
    );
    const keys = redis.eval.mock.calls[0][1] as string[];
    expect(keys.some((k) => k.includes('burst'))).toBe(true);
    expect(keys.some((k) => k.includes('quota'))).toBe(true);
  });

  it('uses the burst window reset instead of the Redis key TTL', async () => {
    resetPolicySchemaCacheForTests();
    resetAdvancedRateLimitSchemaCacheForTests();
    prisma.$queryRawUnsafe.mockResolvedValue([]);
    prisma.rateLimitPolicy.findFirst.mockResolvedValueOnce({
      id: 'pol-multi',
      projectId: 'project-1',
      shortLimit: 10,
      shortWindowSeconds: 60,
      longLimit: 100,
      longWindowSeconds: 3600,
      extraWindows: [{ name: 'hour', limit: 50, windowSeconds: 3600 }],
      burstLimit: 5,
      burstWindowSeconds: 1,
      quotaLimit: 1000,
      quotaPeriodSeconds: 86400,
      status: 'ACTIVE',
      isDefault: false,
    });
    // denied on the burst window; Redis TTL is the inflated key expiry.
    redis.eval.mockResolvedValue([0, 3, 61, 1, 1, 1, 5, 1]);

    const decision = await service.consume(
      { ...apiKey, policyId: 'pol-multi' },
      { method: 'GET', path: '/v1/gateway/x', clientIp: '203.0.113.9' },
    );

    expect(decision.allowed).toBe(false);
    expect(decision.deniedBy).toBe('burst');
    expect(decision.deniedWindowId).toBe('burst');
    expect(decision.retryAfterSeconds).toBe(1);
  });

  it('blocks when minute limit is exceeded without counting as used beyond limit', async () => {
    redis.eval.mockResolvedValue([0, 2, 1, 'minute', 30]);

    const decision = await service.consume(apiKey);

    expect(decision.allowed).toBe(false);
    expect(decision.deniedBy).toBe('minute');
    expect(decision.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(decision.retryAfterSeconds).toBeLessThanOrEqual(60);
    expect(decision.minuteRemaining).toBe(0);
    expect(decision.minuteUsed).toBe(2);
  });

  it('blocks when day limit is exceeded', async () => {
    redis.eval.mockResolvedValue([0, 1, 5, 'day', 1200]);

    const decision = await service.consume(apiKey);

    expect(decision.allowed).toBe(false);
    expect(decision.deniedBy).toBe('day');
    expect(decision.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(decision.retryAfterSeconds).toBeLessThanOrEqual(86400);
  });

  it('fails closed with 503 by default when Redis is unavailable', async () => {
    redis.eval.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(service.consume(apiKey)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('fails open only when RATE_LIMIT_FAIL_OPEN is explicitly enabled', async () => {
    configGet.mockImplementation((key: string) => {
      if (key === 'rateLimitFailOpen') return true;
      if (key === 'nodeEnv') return 'test';
      return undefined;
    });
    redis.eval.mockRejectedValue(new Error('ECONNREFUSED'));
    const decision = await service.consume(apiKey);
    expect(decision.allowed).toBe(true);
  });

  it('denies matching CLIENT_IP rules when client IP is missing', async () => {
    resetPolicySchemaCacheForTests();
    resetAdvancedRateLimitSchemaCacheForTests();
    prisma.$queryRawUnsafe.mockResolvedValue([]);
    prisma.rateLimitPolicy.findFirst.mockResolvedValueOnce({
      id: 'pol-ip',
      projectId: 'project-1',
      shortLimit: 10,
      shortWindowSeconds: 60,
      longLimit: 100,
      longWindowSeconds: 3600,
      extraWindows: [],
      status: 'ACTIVE',
      isDefault: false,
    });
    prisma.rateLimitRule.findMany.mockResolvedValueOnce([
      {
        id: 'rule-ip',
        name: 'per-ip',
        scope: RateLimitRuleScope.CLIENT_IP,
        status: 'ACTIVE',
        priority: 10,
        limit: 20,
        windowSeconds: 60,
        matchMethod: null,
        matchPathPrefix: null,
      },
    ]);

    await expect(
      service.consume(
        { ...apiKey, policyId: 'pol-ip' },
        { method: 'GET', path: '/v1/gateway/x', clientIp: null },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('matches ENDPOINT rules against the proxied path prefix (not /v1/gateway)', async () => {
    resetPolicySchemaCacheForTests();
    resetAdvancedRateLimitSchemaCacheForTests();
    prisma.$queryRawUnsafe.mockResolvedValue([]);
    prisma.rateLimitPolicy.findFirst.mockResolvedValue({
      id: 'pol-ep',
      projectId: 'project-1',
      shortLimit: 100,
      shortWindowSeconds: 60,
      longLimit: 1000,
      longWindowSeconds: 3600,
      extraWindows: [],
      status: 'ACTIVE',
      isDefault: false,
    });
    prisma.rateLimitRule.findMany.mockResolvedValue([
      {
        id: 'rule-ep',
        name: 'users-prefix',
        scope: RateLimitRuleScope.ENDPOINT,
        status: 'ACTIVE',
        priority: 10,
        limit: 1,
        windowSeconds: 60,
        matchMethod: 'GET',
        matchPathPrefix: '/users',
      },
    ]);
    redis.eval.mockResolvedValue([1, -1, 0, 1, 1, 1]);

    const matched = await service.consume(
      { ...apiKey, policyId: 'pol-ep' },
      { method: 'GET', path: '/users/123', clientIp: '203.0.113.9' },
    );
    expect(matched.allowed).toBe(true);
    const matchedKeys = redis.eval.mock.calls[0][1] as string[];
    expect(matchedKeys.some((k) => k.includes('rule:rule-ep'))).toBe(true);

    redis.eval.mockClear();
    redis.eval.mockResolvedValue([1, -1, 0, 1, 1]);
    const skipped = await service.consume(
      { ...apiKey, policyId: 'pol-ep' },
      {
        method: 'GET',
        path: '/v1/gateway/acme/users/123',
        clientIp: '203.0.113.9',
      },
    );
    expect(skipped.allowed).toBe(true);
    const skippedKeys = redis.eval.mock.calls[0][1] as string[];
    expect(skippedKeys.some((k) => k.includes('rule:rule-ep'))).toBe(false);

    redis.eval.mockClear();
    redis.eval.mockResolvedValue([1, -1, 0, 1, 1]);
    const other = await service.consume(
      { ...apiKey, policyId: 'pol-ep' },
      { method: 'GET', path: '/orders/1', clientIp: '203.0.113.9' },
    );
    expect(other.allowed).toBe(true);
    const otherKeys = redis.eval.mock.calls[0][1] as string[];
    expect(otherKeys.some((k) => k.includes('rule:rule-ep'))).toBe(false);

    redis.eval.mockClear();
    redis.eval.mockResolvedValue([1, -1, 0, 1, 1]);
    const adjacent = await service.consume(
      { ...apiKey, policyId: 'pol-ep' },
      { method: 'GET', path: '/users-admin', clientIp: '203.0.113.9' },
    );
    expect(adjacent.allowed).toBe(true);
    const adjacentKeys = redis.eval.mock.calls[0][1] as string[];
    expect(adjacentKeys.some((k) => k.includes('rule:rule-ep'))).toBe(false);
  });

  it('still applies API_KEY and USER rules regardless of gateway path shape', async () => {
    resetPolicySchemaCacheForTests();
    resetAdvancedRateLimitSchemaCacheForTests();
    prisma.$queryRawUnsafe.mockResolvedValue([]);
    prisma.rateLimitPolicy.findFirst.mockResolvedValue({
      id: 'pol-key',
      projectId: 'project-1',
      shortLimit: 100,
      shortWindowSeconds: 60,
      longLimit: 1000,
      longWindowSeconds: 3600,
      extraWindows: [],
      status: 'ACTIVE',
      isDefault: false,
    });
    prisma.rateLimitRule.findMany.mockResolvedValue([
      {
        id: 'rule-key',
        name: 'per-key',
        scope: RateLimitRuleScope.API_KEY,
        status: 'ACTIVE',
        priority: 10,
        limit: 5,
        windowSeconds: 60,
        matchMethod: null,
        matchPathPrefix: null,
      },
      {
        id: 'rule-user',
        name: 'per-user',
        scope: RateLimitRuleScope.USER,
        status: 'ACTIVE',
        priority: 20,
        limit: 8,
        windowSeconds: 60,
        matchMethod: null,
        matchPathPrefix: null,
      },
    ]);
    redis.eval.mockResolvedValue([1, -1, 0, 1, 1, 1, 1]);

    await service.consume(
      { ...apiKey, policyId: 'pol-key' },
      {
        method: 'GET',
        path: '/users/1',
        clientIp: '203.0.113.9',
      },
    );
    const keys = redis.eval.mock.calls[0][1] as string[];
    expect(keys.some((k) => k.includes('rule:rule-key'))).toBe(true);
    expect(keys.some((k) => k.includes('rule:rule-user'))).toBe(true);
  });

  it('peeks current usage without calling Lua/eval', async () => {
    redis.get.mockResolvedValueOnce('1').mockResolvedValueOnce('2');

    const usage = await service.peek(apiKey);

    expect(redis.eval).not.toHaveBeenCalled();
    expect(usage.minuteUsed).toBe(1);
    expect(usage.dayUsed).toBe(2);
    expect(usage.minuteRemaining).toBe(1);
    expect(redis.get.mock.calls[0][0]).toContain('rl:s:key-1:');
    expect(redis.get.mock.calls[1][0]).toContain('rl:l:key-1:');
  });

  it('peeks multi-window short/long counters from rl:w keys (consume parity)', async () => {
    resetPolicySchemaCacheForTests();
    resetAdvancedRateLimitSchemaCacheForTests();
    prisma.$queryRawUnsafe.mockResolvedValue([]);
    prisma.rateLimitPolicy.findFirst.mockResolvedValueOnce({
      id: 'pol-multi',
      projectId: 'project-1',
      shortLimit: 10,
      shortWindowSeconds: 60,
      longLimit: 100,
      longWindowSeconds: 3600,
      extraWindows: [],
      burstLimit: 5,
      burstWindowSeconds: 1,
      quotaLimit: 1000,
      quotaPeriodSeconds: 86400,
      status: 'ACTIVE',
      isDefault: false,
    });
    redis.get.mockImplementation(async (key: string) => {
      if (key.includes('rl:w:short:')) return '3';
      if (key.includes('rl:w:long:')) return '7';
      if (key.includes('rl:w:burst:')) return '1';
      if (key.includes('rl:w:quota:')) return '40';
      return '0';
    });

    const usage = await service.peek({ ...apiKey, policyId: 'pol-multi' });

    expect(redis.eval).not.toHaveBeenCalled();
    expect(usage.minuteUsed).toBe(3);
    expect(usage.dayUsed).toBe(7);
    expect(usage.windows.find((w) => w.id === 'quota')?.used).toBe(40);
    expect(usage.windows.find((w) => w.id === 'burst')?.used).toBe(1);
    expect(
      redis.get.mock.calls.some((call) => String(call[0]).includes('rl:s:')),
    ).toBe(false);
    expect(
      redis.get.mock.calls.some((call) =>
        String(call[0]).includes('rl:w:short:'),
      ),
    ).toBe(true);
  });

  it('throws 503 when peek cannot read Redis counters', async () => {
    redis.get.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(service.peek(apiKey)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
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
