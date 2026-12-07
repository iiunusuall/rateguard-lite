import type {
  AnalyticsActivityItem,
  AnalyticsOverview,
  AnalyticsTimeseriesPoint,
} from '@rateguard/shared';
import { apiFetch } from '@/lib/api';

export type AnalyticsRangePreset = '24h' | '7d' | '30d';

function rangeQuery(range: AnalyticsRangePreset) {
  return `range=${encodeURIComponent(range)}`;
}

export function fetchAnalyticsOverview(
  orgId: string,
  projectId: string,
  range: AnalyticsRangePreset,
) {
  return apiFetch<AnalyticsOverview>(
    `/v1/organizations/${orgId}/projects/${projectId}/analytics/overview?${rangeQuery(range)}`,
  );
}

export function fetchAnalyticsTimeseries(
  orgId: string,
  projectId: string,
  range: AnalyticsRangePreset,
) {
  return apiFetch<{
    bucketHours: number;
    points: AnalyticsTimeseriesPoint[];
  }>(
    `/v1/organizations/${orgId}/projects/${projectId}/analytics/timeseries?${rangeQuery(range)}`,
  );
}

export function fetchStatusCodes(
  orgId: string,
  projectId: string,
  range: AnalyticsRangePreset,
) {
  return apiFetch<{ items: Array<{ statusCode: number; count: number }> }>(
    `/v1/organizations/${orgId}/projects/${projectId}/analytics/status-codes?${rangeQuery(range)}`,
  );
}

export function fetchErrorBreakdown(
  orgId: string,
  projectId: string,
  range: AnalyticsRangePreset,
) {
  return apiFetch<{ items: Array<{ category: string; count: number }> }>(
    `/v1/organizations/${orgId}/projects/${projectId}/analytics/errors?${rangeQuery(range)}`,
  );
}

export function fetchTopKeys(
  orgId: string,
  projectId: string,
  range: AnalyticsRangePreset,
) {
  return apiFetch<{
    items: Array<{
      apiKeyId: string | null;
      name: string;
      keyPrefix: string | null;
      requests: number;
    }>;
  }>(
    `/v1/organizations/${orgId}/projects/${projectId}/analytics/top-keys?${rangeQuery(range)}`,
  );
}

export function fetchTopUpstreams(
  orgId: string,
  projectId: string,
  range: AnalyticsRangePreset,
) {
  return apiFetch<{
    items: Array<{
      upstreamId: string | null;
      name: string;
      slug: string | null;
      requests: number;
    }>;
  }>(
    `/v1/organizations/${orgId}/projects/${projectId}/analytics/top-upstreams?${rangeQuery(range)}`,
  );
}

export function fetchUtilization(
  orgId: string,
  projectId: string,
  range: AnalyticsRangePreset,
) {
  return apiFetch<{
    requests: number;
    rateLimited: number;
    utilizationPercent: number;
  }>(
    `/v1/organizations/${orgId}/projects/${projectId}/analytics/utilization?${rangeQuery(range)}`,
  );
}

export function fetchActivity(
  orgId: string,
  projectId: string,
  range: AnalyticsRangePreset,
  page = 1,
) {
  return apiFetch<{
    page: number;
    pageSize: number;
    total: number;
    items: AnalyticsActivityItem[];
  }>(
    `/v1/organizations/${orgId}/projects/${projectId}/analytics/activity?${rangeQuery(range)}&page=${page}&pageSize=20`,
  );
}
