'use client';

import { Suspense, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AnalyticsSectionShell,
  AnalyticsWorkspaceProvider,
  useAnalyticsSectionContext,
} from '@/features/analytics/analytics-section-shell';
import {
  fetchLatencySummary,
  fetchLatencyTrend,
  fetchUtilization,
} from '@/features/analytics/api';
import { formatBucketLabel } from '@/features/analytics/labels';
import { MetricCard } from '@/components/ui/metric-card';
import { SimpleBarChart } from '@/components/ui/simple-chart';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';

function formatLatency(
  value: number | null | undefined,
  formatNumber: (value: number) => string,
  msLabel: string,
) {
  if (value == null) return '—';
  return `${formatNumber(value)} ${msLabel}`;
}

function PerformanceContent() {
  const { t, formatNumber, locale } = useI18n();
  const { orgId, projectId, range, analyticsAllowed, contextReady } =
    useAnalyticsSectionContext();

  const latencyQuery = useQuery({
    queryKey: ['analytics', 'latency', orgId, projectId, range],
    queryFn: () => fetchLatencySummary(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
  });
  const trendQuery = useQuery({
    queryKey: ['analytics', 'latency-trend', orgId, projectId, range],
    queryFn: () => fetchLatencyTrend(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
  });
  const utilizationQuery = useQuery({
    queryKey: ['analytics', 'utilization', orgId, projectId, range],
    queryFn: () => fetchUtilization(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
  });

  const latencyTrendPoints = useMemo(
    () =>
      (trendQuery.data?.points ?? [])
        .filter((point) => point.samples > 0)
        .map((point) => ({
          label: formatBucketLabel(point.timestamp, locale),
          value: point.averageMs ?? 0,
          secondary: point.p95Ms ?? undefined,
        })),
    [trendQuery.data?.points, locale],
  );

  const schemaMissing =
    latencyQuery.error instanceof ApiError && latencyQuery.error.status === 503;
  const forbidden =
    latencyQuery.error instanceof ApiError && latencyQuery.error.status === 403;
  const latency = latencyQuery.data;
  const ms = t('monitoring.ms');

  const retry = () => {
    void latencyQuery.refetch();
    void trendQuery.refetch();
    void utilizationQuery.refetch();
  };

  return (
    <AnalyticsSectionShell
      title={t('analyticsNav.performance')}
      description={t('analyticsNav.performanceDescription')}
      helpArticleId="feat-analytics"
      loading={
        latencyQuery.isLoading ||
        trendQuery.isLoading ||
        utilizationQuery.isLoading
      }
      schemaMissing={schemaMissing}
      forbidden={forbidden}
      error={latencyQuery.isError && !schemaMissing && !forbidden}
      onRetry={retry}
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <MetricCard
          label={t('monitoring.avgLatency')}
          value={formatLatency(latency?.averageMs, formatNumber, ms)}
          hint={
            latency
              ? t('monitoring.latencySamplesHint').replace(
                  '{count}',
                  formatNumber(latency.samples),
                )
              : undefined
          }
        />
        <MetricCard
          label={t('monitoring.p50Latency')}
          value={formatLatency(latency?.p50Ms, formatNumber, ms)}
        />
        <MetricCard
          label={t('monitoring.p95Latency')}
          value={formatLatency(latency?.p95Ms, formatNumber, ms)}
        />
        <MetricCard
          label={t('monitoring.p99Latency')}
          value={formatLatency(latency?.p99Ms, formatNumber, ms)}
        />
        <MetricCard
          label={t('monitoring.minLatency')}
          value={formatLatency(latency?.minMs, formatNumber, ms)}
        />
        <MetricCard
          label={t('monitoring.maxLatency')}
          value={formatLatency(latency?.maxMs, formatNumber, ms)}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <MetricCard
          label={t('monitoring.utilization')}
          value={
            utilizationQuery.data
              ? `${formatNumber(utilizationQuery.data.utilizationPercent)}%`
              : '—'
          }
          hint={
            utilizationQuery.data
              ? `${formatNumber(utilizationQuery.data.rateLimited)} / ${formatNumber(utilizationQuery.data.requests)}`
              : undefined
          }
          tone="warning"
        />
        <MetricCard
          label={t('monitoring.latencySamples')}
          value={formatNumber(latency?.samples ?? 0)}
        />
      </div>

      <Card className="min-w-0">
        <CardHeader className="flex flex-row items-center justify-between gap-3 p-4 pb-2">
          <CardTitle className="text-sm">
            {t('monitoring.latencyTrendTitle')}
          </CardTitle>
          {trendQuery.isError ? (
            <Button size="sm" variant="secondary" onClick={retry}>
              {t('dashboard.retry')}
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="p-4 pt-0">
          {trendQuery.isError ? (
            <p className="py-6 text-center text-sm text-danger">
              {t('monitoring.loadFailed')}
            </p>
          ) : (
            <SimpleBarChart
              points={latencyTrendPoints}
              emptyLabel={t('monitoring.chartEmpty')}
              primaryLabel={t('monitoring.avgLatency')}
              secondaryLabel={t('monitoring.p95Latency')}
              height={200}
            />
          )}
        </CardContent>
      </Card>
    </AnalyticsSectionShell>
  );
}

export default function PerformancePage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <AnalyticsWorkspaceProvider>
        <PerformanceContent />
      </AnalyticsWorkspaceProvider>
    </Suspense>
  );
}
