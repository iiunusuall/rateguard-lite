import type { AnalyticsTimeseriesPoint } from '@rateguard/shared';
import type { ProjectUsageOverview, ProjectUsageOverviewItem } from './types';
import {
  formatDurationSeconds,
  itemHasQuota,
  usageProgressPercent,
} from './map-overview';

export type PageKeyDistribution = {
  scope: 'page' | 'unavailable';
  healthy: number | null;
  approaching: number | null;
  atOrAbove: number | null;
  revokedOnPage: number;
  activeOnPage: number;
  totalOnPage: number;
};

export type LiveKeySnapshot = {
  apiKeyId: string;
  name: string;
  keyPrefix: string;
  status: string;
  state: ProjectUsageOverviewItem['state'];
  windowId: string | null;
  windowSeconds: number | null;
  used: number | null;
  limit: number | null;
  remaining: number | null;
  percent: number | null;
  resetSeconds: number | null;
  source: 'quota' | 'tightest' | 'none';
};

export type RejectionRatePoint = {
  timestamp: string;
  label: string;
  total: number;
  rateLimited: number;
  /** Rejection rate percent, or null when total is zero (not shown as 0%). */
  rejectionPercent: number | null;
};

/** Page-scoped live key health distribution from overview items/summary. */
export function buildPageKeyDistribution(
  overview: ProjectUsageOverview | null | undefined,
): PageKeyDistribution {
  if (!overview) {
    return {
      scope: 'unavailable',
      healthy: null,
      approaching: null,
      atOrAbove: null,
      revokedOnPage: 0,
      activeOnPage: 0,
      totalOnPage: 0,
    };
  }

  const totalOnPage = overview.items.length;
  const revokedOnPage = overview.items.filter(
    (item) => item.status !== 'ACTIVE',
  ).length;
  const activeItems = overview.items.filter((item) => item.status === 'ACTIVE');
  const activeOnPage = activeItems.length;

  if (!overview.redisAvailable || overview.summary.summaryScope !== 'page') {
    return {
      scope: 'unavailable',
      healthy: null,
      approaching: null,
      atOrAbove: null,
      revokedOnPage,
      activeOnPage,
      totalOnPage,
    };
  }

  const approaching = overview.summary.keysApproaching;
  const atOrAbove =
    overview.summary.keysCritical + overview.summary.keysExceeded;
  const healthy = Math.max(0, activeOnPage - approaching - atOrAbove);

  return {
    scope: 'page',
    healthy,
    approaching,
    atOrAbove,
    revokedOnPage,
    activeOnPage,
    totalOnPage,
  };
}

/**
 * Compact live Redis snapshots for keys on the current page.
 * Prefers quota window; otherwise tightest window by utilization.
 */
export function buildLiveKeySnapshots(
  overview: ProjectUsageOverview | null | undefined,
): LiveKeySnapshot[] {
  if (!overview?.redisAvailable) return [];

  return overview.items.map((item) => {
    if (item.status !== 'ACTIVE' || item.windows.length === 0) {
      return {
        apiKeyId: item.apiKeyId,
        name: item.name,
        keyPrefix: item.keyPrefix,
        status: item.status,
        state: item.state,
        windowId: null,
        windowSeconds: null,
        used: null,
        limit: null,
        remaining: null,
        percent: null,
        resetSeconds: null,
        source: 'none' as const,
      };
    }

    if (itemHasQuota(item)) {
      const quota = item.windows.find((window) => window.id === 'quota');
      return {
        apiKeyId: item.apiKeyId,
        name: item.name,
        keyPrefix: item.keyPrefix,
        status: item.status,
        state: item.state,
        windowId: 'quota',
        windowSeconds: item.quotaPeriodSeconds,
        used: item.quotaUsed,
        limit: item.quotaLimit,
        remaining: item.quotaRemaining,
        percent: usageProgressPercent(item.quotaUsed, item.quotaLimit),
        resetSeconds: quota?.resetSeconds ?? null,
        source: 'quota' as const,
      };
    }

    const tightest = [...item.windows].sort((a, b) => {
      const ra = a.limit <= 0 ? 0 : a.used / a.limit;
      const rb = b.limit <= 0 ? 0 : b.used / b.limit;
      return rb - ra;
    })[0];

    return {
      apiKeyId: item.apiKeyId,
      name: item.name,
      keyPrefix: item.keyPrefix,
      status: item.status,
      state: item.state,
      windowId: tightest?.id ?? null,
      windowSeconds: tightest?.windowSeconds ?? null,
      used: tightest?.used ?? null,
      limit: tightest?.limit ?? null,
      remaining: tightest?.remaining ?? null,
      percent: usageProgressPercent(tightest?.used, tightest?.limit),
      resetSeconds: tightest?.resetSeconds ?? null,
      source: tightest ? ('tightest' as const) : ('none' as const),
    };
  });
}

/** Rejection rate from analytics utilization endpoint (NOT quota fill). */
export function computeRejectionRate(
  requests: number | null | undefined,
  rateLimited: number | null | undefined,
): number | null {
  if (
    typeof requests !== 'number' ||
    typeof rateLimited !== 'number' ||
    !Number.isFinite(requests) ||
    !Number.isFinite(rateLimited) ||
    requests <= 0
  ) {
    return null;
  }
  return Math.round((rateLimited / requests) * 1000) / 10;
}

export function mapRejectionRatePoints(
  points: AnalyticsTimeseriesPoint[] | null | undefined,
  labelFor: (timestamp: string) => string,
): RejectionRatePoint[] {
  if (!Array.isArray(points)) return [];
  return points.map((point) => ({
    timestamp: point.timestamp,
    label: labelFor(point.timestamp),
    total: point.total,
    rateLimited: point.rateLimited,
    rejectionPercent: computeRejectionRate(point.total, point.rateLimited),
  }));
}

export function distributionSegments(
  distribution: PageKeyDistribution,
): Array<{ id: 'healthy' | 'approaching' | 'atOrAbove'; count: number }> | null {
  if (distribution.scope !== 'page') return null;
  if (
    distribution.healthy == null ||
    distribution.approaching == null ||
    distribution.atOrAbove == null
  ) {
    return null;
  }
  return [
    { id: 'healthy', count: distribution.healthy },
    { id: 'approaching', count: distribution.approaching },
    { id: 'atOrAbove', count: distribution.atOrAbove },
  ];
}

export function formatWindowDurationLabel(
  seconds: number | null | undefined,
  labels: Parameters<typeof formatDurationSeconds>[1],
): string {
  return formatDurationSeconds(seconds, labels);
}
