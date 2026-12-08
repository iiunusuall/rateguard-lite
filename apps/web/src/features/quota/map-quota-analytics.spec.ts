import { describe, expect, it } from 'vitest';
import {
  buildLiveKeySnapshots,
  buildPageKeyDistribution,
  computeRejectionRate,
  distributionSegments,
  mapRejectionRatePoints,
} from './map-quota-analytics';
import type { ProjectUsageOverview } from './types';

const overview = (
  overrides: Partial<ProjectUsageOverview> = {},
): ProjectUsageOverview => ({
  organizationId: 'org-1',
  projectId: 'proj-1',
  advancedSchemaReady: true,
  redisAvailable: true,
  page: 1,
  pageSize: 20,
  totalKeys: 5,
  summary: {
    activeKeys: 4,
    keysWithBoundPolicy: 3,
    keysApproaching: 1,
    keysCritical: 0,
    keysExceeded: 1,
    summaryScope: 'page',
    sharedQuotaPeriodSeconds: 86400,
    totalConfiguredQuota: 2000,
    quotaAggregationNote: 'page',
  },
  items: [
    {
      apiKeyId: 'k1',
      name: 'Healthy',
      keyPrefix: 'rg_a',
      status: 'ACTIVE',
      lastUsedAt: null,
      policyId: 'p1',
      policySource: 'api_key_policy',
      windows: [
        {
          id: 'short',
          limit: 100,
          used: 10,
          remaining: 90,
          windowSeconds: 60,
          resetSeconds: 20,
        },
      ],
      tightestUtilizationPercent: 10,
      state: 'normal',
      quotaLimit: null,
      quotaPeriodSeconds: null,
      quotaUsed: null,
      quotaRemaining: null,
    },
    {
      apiKeyId: 'k2',
      name: 'Near',
      keyPrefix: 'rg_b',
      status: 'ACTIVE',
      lastUsedAt: null,
      policyId: 'p1',
      policySource: 'api_key_policy',
      windows: [
        {
          id: 'quota',
          limit: 1000,
          used: 850,
          remaining: 150,
          windowSeconds: 86400,
          resetSeconds: 1000,
        },
      ],
      tightestUtilizationPercent: 85,
      state: 'approaching',
      quotaLimit: 1000,
      quotaPeriodSeconds: 86400,
      quotaUsed: 850,
      quotaRemaining: 150,
    },
    {
      apiKeyId: 'k3',
      name: 'Over',
      keyPrefix: 'rg_c',
      status: 'ACTIVE',
      lastUsedAt: null,
      policyId: 'p1',
      policySource: 'api_key_policy',
      windows: [
        {
          id: 'quota',
          limit: 1000,
          used: 1000,
          remaining: 0,
          windowSeconds: 86400,
          resetSeconds: 1000,
        },
      ],
      tightestUtilizationPercent: 100,
      state: 'exceeded',
      quotaLimit: 1000,
      quotaPeriodSeconds: 86400,
      quotaUsed: 1000,
      quotaRemaining: 0,
    },
    {
      apiKeyId: 'k4',
      name: 'Revoked',
      keyPrefix: 'rg_d',
      status: 'REVOKED',
      lastUsedAt: null,
      policyId: null,
      policySource: null,
      windows: [],
      tightestUtilizationPercent: null,
      state: 'normal',
      quotaLimit: null,
      quotaPeriodSeconds: null,
      quotaUsed: null,
      quotaRemaining: null,
    },
  ],
  ...overrides,
});

describe('map-quota-analytics', () => {
  it('builds page-scoped distribution without treating Redis-down as zeros', () => {
    const dist = buildPageKeyDistribution(overview());
    expect(dist.scope).toBe('page');
    expect(dist.approaching).toBe(1);
    expect(dist.atOrAbove).toBe(1);
    expect(dist.healthy).toBe(1);
    expect(dist.revokedOnPage).toBe(1);

    const unavailable = buildPageKeyDistribution(
      overview({
        redisAvailable: false,
        items: [],
        summary: {
          ...overview().summary,
          summaryScope: 'unavailable',
          keysApproaching: 0,
          keysCritical: 0,
          keysExceeded: 0,
        },
      }),
    );
    expect(unavailable.scope).toBe('unavailable');
    expect(unavailable.healthy).toBeNull();
    expect(unavailable.approaching).toBeNull();
    expect(distributionSegments(unavailable)).toBeNull();
  });

  it('prefers quota windows for live snapshots and skips missing quota as zero', () => {
    const snaps = buildLiveKeySnapshots(overview());
    expect(snaps.find((s) => s.apiKeyId === 'k2')?.source).toBe('quota');
    expect(snaps.find((s) => s.apiKeyId === 'k2')?.percent).toBe(85);
    expect(snaps.find((s) => s.apiKeyId === 'k1')?.source).toBe('tightest');
    expect(snaps.find((s) => s.apiKeyId === 'k1')?.percent).toBe(10);
    expect(snaps.find((s) => s.apiKeyId === 'k4')?.source).toBe('none');
    expect(snaps.find((s) => s.apiKeyId === 'k4')?.percent).toBeNull();
    expect(buildLiveKeySnapshots(overview({ redisAvailable: false }))).toEqual(
      [],
    );
  });

  it('computes rejection rate only when requests are positive', () => {
    expect(computeRejectionRate(100, 25)).toBe(25);
    expect(computeRejectionRate(0, 0)).toBeNull();
    expect(computeRejectionRate(null, 5)).toBeNull();
    expect(computeRejectionRate(10, 0)).toBe(0);
  });

  it('maps timeseries rejection points and omits zero-request percentages', () => {
    const points = mapRejectionRatePoints(
      [
        {
          timestamp: '2026-03-08T00:00:00.000Z',
          total: 0,
          successful: 0,
          failed: 0,
          rateLimited: 0,
        },
        {
          timestamp: '2026-03-08T01:00:00.000Z',
          total: 40,
          successful: 30,
          failed: 5,
          rateLimited: 5,
        },
      ],
      (ts) => ts,
    );
    expect(points[0].rejectionPercent).toBeNull();
    expect(points[1].rejectionPercent).toBe(12.5);
  });

  it('keeps historical rejection semantics distinct from quota utilization', () => {
    const segments = distributionSegments(buildPageKeyDistribution(overview()));
    expect(segments?.map((s) => s.id)).toEqual([
      'healthy',
      'approaching',
      'atOrAbove',
    ]);
    // utilizationPercent from backend is rejection rate; mapping never relabels it as quota fill.
    expect(computeRejectionRate(200, 10)).toBe(5);
  });
});
