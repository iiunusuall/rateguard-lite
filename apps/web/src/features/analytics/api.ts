import type {
  AnalyticsActivityItem,
  AnalyticsEndpointSort,
  AnalyticsEndpointsPage,
  AnalyticsLatencySummary,
  AnalyticsLatencyTrend,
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
    range: { from: string; to: string };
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
      upstreamErrors?: number;
      p95LatencyMs?: number | null;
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

export type ActivityStatus = '2xx' | '4xx' | '5xx' | '429';

export function fetchActivity(
  orgId: string,
  projectId: string,
  range: AnalyticsRangePreset,
  page = 1,
  status?: ActivityStatus,
) {
  return apiFetch<{
    page: number;
    pageSize: number;
    total: number;
    items: AnalyticsActivityItem[];
  }>(
    `/v1/organizations/${orgId}/projects/${projectId}/analytics/activity?${rangeQuery(range)}&page=${page}&pageSize=20${status ? `&status=${encodeURIComponent(status)}` : ''}`,
  );
}

export function fetchLatencySummary(
  orgId: string,
  projectId: string,
  range: AnalyticsRangePreset,
) {
  return apiFetch<AnalyticsLatencySummary>(
    `/v1/organizations/${orgId}/projects/${projectId}/analytics/latency?${rangeQuery(range)}`,
  );
}

export function fetchLatencyTrend(
  orgId: string,
  projectId: string,
  range: AnalyticsRangePreset,
) {
  return apiFetch<AnalyticsLatencyTrend>(
    `/v1/organizations/${orgId}/projects/${projectId}/analytics/latency-trend?${rangeQuery(range)}`,
  );
}

export function fetchEndpointAggregates(
  orgId: string,
  projectId: string,
  range: AnalyticsRangePreset,
  page = 1,
  pageSize = 20,
  sortBy: AnalyticsEndpointSort = 'requests',
) {
  return apiFetch<AnalyticsEndpointsPage>(
    `/v1/organizations/${orgId}/projects/${projectId}/analytics/endpoints?${rangeQuery(range)}&page=${page}&pageSize=${pageSize}&sortBy=${encodeURIComponent(sortBy)}`,
  );
}
