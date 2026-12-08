import { describe, expect, it } from 'vitest';
import { clampUsagePageSize } from './api';
import {
  buildOverviewMetrics,
  classifyEmptyOverview,
  containsRawApiKeyMaterial,
  formatDurationSeconds,
  itemHasQuota,
  maskApiKeyPrefix,
  policySourceLabelKey,
  resetCountdownLabel,
  usageProgressPercent,
  visibleWindowsForSchema,
} from './map-overview';
import type { ProjectUsageOverview } from './types';

const baseOverview = (
  overrides: Partial<ProjectUsageOverview> = {},
): ProjectUsageOverview => ({
  organizationId: 'org-1',
  projectId: 'proj-1',
  advancedSchemaReady: true,
  redisAvailable: true,
  page: 1,
  pageSize: 20,
  totalKeys: 3,
  summary: {
    activeKeys: 2,
    keysWithBoundPolicy: 1,
    keysApproaching: 1,
    keysCritical: 0,
    keysExceeded: 1,
    summaryScope: 'page',
    sharedQuotaPeriodSeconds: 86400,
    totalConfiguredQuota: 1000,
    quotaAggregationNote: 'page sum',
  },
  items: [
    {
      apiKeyId: 'key-1',
      name: 'Primary',
      keyPrefix: 'rg_abc',
      status: 'ACTIVE',
      lastUsedAt: null,
      policyId: 'pol-1',
      policySource: 'api_key_policy',
      windows: [
        {
          id: 'short',
          limit: 60,
          used: 10,
          remaining: 50,
          windowSeconds: 60,
          resetSeconds: 30,
        },
        {
          id: 'quota',
          limit: 1000,
          used: 200,
          remaining: 800,
          windowSeconds: 86400,
          resetSeconds: 3600,
        },
      ],
      tightestUtilizationPercent: 20,
      state: 'normal',
      quotaLimit: 1000,
      quotaPeriodSeconds: 86400,
      quotaUsed: 200,
      quotaRemaining: 800,
    },
  ],
  ...overrides,
});

describe('quota map-overview', () => {
  it('masks key prefixes and never treats long tokens as display prefixes', () => {
    expect(maskApiKeyPrefix('rg_live')).toBe('rg_live…');
    expect(maskApiKeyPrefix('')).toBe('—');
    expect(maskApiKeyPrefix(null)).toBe('—');
    const long = 'rg_' + 'x'.repeat(48);
    expect(maskApiKeyPrefix(long).endsWith('…')).toBe(true);
    expect(maskApiKeyPrefix(long).length).toBeLessThan(long.length);
    expect(containsRawApiKeyMaterial(long)).toBe(true);
    expect(containsRawApiKeyMaterial('rg_live')).toBe(false);
  });

  it('labels page-scoped summary metrics and hides zeros when Redis is unavailable', () => {
    const pageMetrics = buildOverviewMetrics(baseOverview());
    const approaching = pageMetrics.find((m) => m.kind === 'approaching');
    expect(approaching?.scope).toBe('page');
    expect(approaching?.value).toBe(1);
    const atOrAbove = pageMetrics.find((m) => m.kind === 'atOrAbove');
    expect(atOrAbove?.value).toBe(1);
    expect(atOrAbove?.scope).toBe('page');

    const redisDown = buildOverviewMetrics(
      baseOverview({
        redisAvailable: false,
        items: [],
        summary: {
          activeKeys: 2,
          keysWithBoundPolicy: 1,
          keysApproaching: 0,
          keysCritical: 0,
          keysExceeded: 0,
          summaryScope: 'unavailable',
          sharedQuotaPeriodSeconds: null,
          totalConfiguredQuota: null,
          quotaAggregationNote: 'Redis unavailable',
        },
      }),
    );
    expect(redisDown.find((m) => m.kind === 'approaching')?.value).toBeNull();
    expect(redisDown.find((m) => m.kind === 'approaching')?.scope).toBe(
      'unavailable',
    );
    expect(redisDown.find((m) => m.kind === 'atOrAbove')?.value).toBeNull();
    expect(redisDown.some((m) => m.kind === 'configuredQuota')).toBe(false);
    expect(redisDown.find((m) => m.kind === 'activeKeys')?.value).toBe(2);
  });

  it('classifies empty and Redis unavailable states distinctly', () => {
    expect(classifyEmptyOverview(undefined)).toBe('loading');
    expect(
      classifyEmptyOverview(
        baseOverview({ redisAvailable: false, items: [], totalKeys: 4 }),
      ),
    ).toBe('redis_unavailable');
    expect(
      classifyEmptyOverview(baseOverview({ totalKeys: 0, items: [] })),
    ).toBe('no_keys');
    expect(
      classifyEmptyOverview(baseOverview({ totalKeys: 2, items: [] })),
    ).toBe('no_live_rows');
    expect(classifyEmptyOverview(baseOverview())).toBe('ready');
  });

  it('filters advanced windows when Phase 7 schema is unavailable', () => {
    const windows = [
      {
        id: 'short',
        limit: 10,
        used: 1,
        remaining: 9,
        windowSeconds: 60,
        resetSeconds: 10,
      },
      {
        id: 'burst',
        limit: 5,
        used: 0,
        remaining: 5,
        windowSeconds: 1,
        resetSeconds: 1,
      },
      {
        id: 'quota',
        limit: 100,
        used: 0,
        remaining: 100,
        windowSeconds: 86400,
        resetSeconds: 100,
      },
      {
        id: 'extra_1',
        limit: 3,
        used: 0,
        remaining: 3,
        windowSeconds: 10,
        resetSeconds: 5,
      },
    ];
    expect(visibleWindowsForSchema(windows, false).map((w) => w.id)).toEqual([
      'short',
    ]);
    expect(visibleWindowsForSchema(windows, true)).toHaveLength(4);
    expect(visibleWindowsForSchema(undefined, true)).toEqual([]);
  });

  it('treats missing quota separately from zero usage', () => {
    expect(itemHasQuota({ quotaLimit: null } as never)).toBe(false);
    expect(itemHasQuota({ quotaLimit: 0 } as never)).toBe(false);
    expect(itemHasQuota({ quotaLimit: 100 } as never)).toBe(true);
    expect(usageProgressPercent(0, 100)).toBe(0);
    expect(usageProgressPercent(null, 100)).toBeNull();
    expect(usageProgressPercent(10, 0)).toBeNull();
  });

  it('formats durations and reset countdowns without fabricating values', () => {
    const durationLabels = {
      unavailable: 'n/a',
      seconds: (n: number) => `${n}s`,
      minutes: (n: number) => `${n}m`,
      hours: (n: number) => `${n}h`,
      days: (n: number) => `${n}d`,
    };
    expect(formatDurationSeconds(null, durationLabels)).toBe('n/a');
    expect(formatDurationSeconds(45, durationLabels)).toBe('45s');
    expect(formatDurationSeconds(120, durationLabels)).toBe('2m');

    const resetLabels = {
      unavailable: 'n/a',
      now: 'now',
      inSeconds: (n: number) => `in ${n}s`,
      inMinutes: (n: number) => `in ${n}m`,
      inHours: (n: number) => `in ${n}h`,
    };
    expect(resetCountdownLabel(undefined, resetLabels)).toBe('n/a');
    expect(resetCountdownLabel(0, resetLabels)).toBe('now');
    expect(resetCountdownLabel(90, resetLabels)).toBe('in 2m');
  });

  it('maps policy sources and clamps pagination page size to backend limits', () => {
    expect(policySourceLabelKey('api_key_policy')).toBe('quota.policySourceKey');
    expect(policySourceLabelKey(null)).toBe('quota.policySourceNone');
    expect(clampUsagePageSize(20)).toBe(20);
    expect(clampUsagePageSize(100)).toBe(50);
    expect(clampUsagePageSize(0)).toBe(20);
  });
});
