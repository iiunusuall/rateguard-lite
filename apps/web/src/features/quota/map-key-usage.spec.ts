import { describe, expect, it } from 'vitest';
import type { ApiKeyUsageDto } from '@rateguard/shared';
import {
  apiKeyUsageHref,
  assertNoRawKeyLeak,
  classifyKeyUsageError,
  mapApiKeyUsage,
} from './map-key-usage';

const baseDto = (overrides: Partial<ApiKeyUsageDto> = {}): ApiKeyUsageDto => ({
  apiKeyId: 'key-1',
  status: 'ACTIVE',
  keyPrefix: 'rg_live_abcd',
  lastUsedAt: '2026-03-01T12:00:00.000Z',
  advancedSchemaReady: true,
  redisAvailable: true,
  policy: {
    id: 'pol-1',
    source: 'api_key_policy',
    shortWindowSeconds: 60,
    longWindowSeconds: 86400,
    burstLimit: 20,
    burstWindowSeconds: 1,
    quotaLimit: 1000,
    quotaPeriodSeconds: 86400,
  },
  limits: {
    requestsPerMinute: 60,
    requestsPerDay: 10000,
    shortLimit: 60,
    longLimit: 10000,
  },
  current: {
    minuteUsed: 12,
    minuteRemaining: 48,
    dayUsed: 100,
    dayRemaining: 9900,
  },
  windows: [
    {
      id: 'short',
      limit: 60,
      used: 12,
      remaining: 48,
      windowSeconds: 60,
      resetSeconds: 25,
    },
    {
      id: 'long',
      limit: 10000,
      used: 100,
      remaining: 9900,
      windowSeconds: 86400,
      resetSeconds: 4000,
    },
    {
      id: 'burst',
      limit: 20,
      used: 2,
      remaining: 18,
      windowSeconds: 1,
      resetSeconds: 1,
    },
    {
      id: 'quota',
      limit: 1000,
      used: 250,
      remaining: 750,
      windowSeconds: 86400,
      resetSeconds: 4000,
    },
    {
      id: 'extra_1',
      limit: 5,
      used: 1,
      remaining: 4,
      windowSeconds: 10,
      resetSeconds: 3,
    },
  ],
  ...overrides,
});

describe('mapApiKeyUsage', () => {
  it('maps enriched usage fields and computes valid percentages', () => {
    const mapped = mapApiKeyUsage(baseDto());
    expect(mapped).not.toBeNull();
    expect(mapped!.keyPrefixMasked).toBe('rg_live_abcd…');
    expect(mapped!.hasQuotaConfig).toBe(true);
    expect(mapped!.hasBurstConfig).toBe(true);
    expect(mapped!.windows).toHaveLength(5);
    const short = mapped!.summaryMetrics.find((m) => m.id === 'shortUsed');
    expect(short?.percent).toBe(20);
    expect(short?.available).toBe(true);
    const quota = mapped!.summaryMetrics.find((m) => m.id === 'quotaUsed');
    expect(quota?.percent).toBe(25);
  });

  it('handles missing optional fields without fabricating values', () => {
    const mapped = mapApiKeyUsage(
      baseDto({
        keyPrefix: undefined,
        lastUsedAt: null,
        policy: {
          id: null,
          source: 'legacy',
          shortWindowSeconds: 60,
          longWindowSeconds: 86400,
        },
        windows: [
          {
            id: 'short',
            limit: 60,
            used: 0,
            remaining: 60,
            windowSeconds: 60,
            resetSeconds: 60,
          },
          {
            id: 'long',
            limit: 10000,
            used: 0,
            remaining: 10000,
            windowSeconds: 86400,
            resetSeconds: 1000,
          },
        ],
      }),
    );
    expect(mapped!.keyPrefixMasked).toBe('—');
    expect(mapped!.lastUsedAt).toBeNull();
    expect(mapped!.hasPolicyId).toBe(false);
    expect(mapped!.policySourceKey).toBe('quota.policySourceLegacy');
    expect(mapped!.hasQuotaConfig).toBe(false);
    expect(mapped!.summaryMetrics.some((m) => m.id === 'quotaUsed')).toBe(
      false,
    );
  });

  it('treats Redis unavailable as live-data unavailable, not zero usage', () => {
    const mapped = mapApiKeyUsage(
      baseDto({
        redisAvailable: false,
        current: {
          minuteUsed: 0,
          minuteRemaining: 0,
          dayUsed: 0,
          dayRemaining: 0,
        },
      }),
    );
    expect(mapped!.liveAvailability).toBe('unavailable');
    expect(mapped!.windows).toEqual([]);
    expect(mapped!.summaryMetrics.every((m) => m.percent == null)).toBe(true);
    expect(mapped!.summaryMetrics.every((m) => !m.available)).toBe(true);
    expect(mapped!.hasQuotaConfig).toBe(true);
  });

  it('filters advanced windows when schema is unavailable', () => {
    const mapped = mapApiKeyUsage(
      baseDto({ advancedSchemaReady: false }),
    );
    expect(mapped!.windows.map((w) => w.id)).toEqual(['short', 'long']);
    expect(mapped!.advancedSchemaReady).toBe(false);
  });

  it('marks revoked keys without implying they are usable', () => {
    const mapped = mapApiKeyUsage(baseDto({ status: 'REVOKED' }));
    expect(mapped!.revoked).toBe(true);
    expect(mapped!.status).toBe('REVOKED');
  });

  it('returns null percent for zero or invalid limits', () => {
    const mapped = mapApiKeyUsage(
      baseDto({
        limits: {
          requestsPerMinute: 0,
          requestsPerDay: 0,
          shortLimit: 0,
          longLimit: 0,
        },
        current: {
          minuteUsed: 0,
          minuteRemaining: 0,
          dayUsed: 0,
          dayRemaining: 0,
        },
        windows: [
          {
            id: 'short',
            limit: 0,
            used: 0,
            remaining: 0,
            windowSeconds: 60,
            resetSeconds: 10,
          },
        ],
        policy: {
          id: null,
          source: 'legacy',
          shortWindowSeconds: 60,
          longWindowSeconds: 86400,
          quotaLimit: 0,
          quotaPeriodSeconds: 86400,
        },
      }),
    );
    expect(mapped!.summaryMetrics[0]?.percent).toBeNull();
    expect(mapped!.hasQuotaConfig).toBe(false);
  });

  it('keeps multiple windows with different durations intact', () => {
    const mapped = mapApiKeyUsage(baseDto());
    const durations = mapped!.windows.map((w) => w.windowSeconds);
    expect(new Set(durations).size).toBeGreaterThan(1);
  });

  it('classifies auth and Redis errors without leaking existence probes', () => {
    expect(classifyKeyUsageError(403)).toBe('forbidden');
    expect(classifyKeyUsageError(404)).toBe('not_found');
    expect(classifyKeyUsageError(503)).toBe('redis_unavailable');
    expect(classifyKeyUsageError(500)).toBe('error');
  });

  it('builds detail hrefs that preserve navigation context', () => {
    expect(
      apiKeyUsageHref('key-1', {
        from: 'quota',
        orgId: 'org-a',
        projectId: 'proj-b',
        name: 'Primary',
      }),
    ).toContain('/monitoring/quota/keys/key-1?');
    expect(
      apiKeyUsageHref('key-1', {
        from: 'management',
        orgId: 'org-a',
        projectId: 'proj-b',
      }),
    ).toContain('from=management');
    expect(apiKeyUsageHref('key-1')).toBe('/monitoring/quota/keys/key-1');
  });

  it('never exposes raw key material in mapped payloads', () => {
    const raw = 'rg_live_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456';
    const mapped = mapApiKeyUsage(baseDto({ keyPrefix: 'rg_live_abcd' }));
    expect(assertNoRawKeyLeak(mapped, [raw])).toBe(true);
    expect(assertNoRawKeyLeak({ keyHash: 'abc' })).toBe(false);
    expect(assertNoRawKeyLeak({ secret: raw }, [raw])).toBe(false);
  });
});
