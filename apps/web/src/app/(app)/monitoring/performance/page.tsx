'use client';

import { Suspense, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AnalyticsSectionShell,
  AnalyticsWorkspaceProvider,
  useAnalyticsSectionContext,
} from '@/features/analytics/analytics-section-shell';
import {
  fetchAnalyticsOverview,
  fetchAnalyticsTimeseries,
  fetchUtilization,
} from '@/features/analytics/api';
import { formatBucketLabel } from '@/features/analytics/labels';
import { MetricCard } from '@/components/ui/metric-card';
import { SimpleBarChart } from '@/components/ui/simple-chart';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';

function PerformanceContent() {
  const { t, formatNumber, locale } = useI18n();
  const { orgId, projectId, range, analyticsAllowed, contextReady } =
    useAnalyticsSectionContext();

  const overviewQuery = useQuery({
    queryKey: ['analytics', 'overview', orgId, projectId, range],
    queryFn: () => fetchAnalyticsOverview(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
  });
  const timeseriesQuery = useQuery({
    queryKey: ['analytics', 'timeseries', orgId, projectId, range],
    queryFn: () => fetchAnalyticsTimeseries(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
  });
  const utilizationQuery = useQuery({
    queryKey: ['analytics', 'utilization', orgId, projectId, range],
    queryFn: () => fetchUtilization(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
  });

  const successErrorPoints = useMemo(
    () =>
      (timeseriesQuery.data?.points ?? []).map((point) => ({
        label: formatBucketLabel(point.timestamp, locale),
        value: point.successful,
        secondary: point.failed,
      })),
    [timeseriesQuery.data?.points, locale],
  );

  const schemaMissing =
    overviewQuery.error instanceof ApiError && overviewQuery.error.status === 503;
  const forbidden =
    overviewQuery.error instanceof ApiError && overviewQuery.error.status === 403;
  const totals = overviewQuery.data?.totals;

  return (
    <AnalyticsSectionShell
      title={t('analyticsNav.performance')}
      description={t('analyticsNav.performanceDescription')}
      loading={overviewQuery.isLoading || timeseriesQuery.isLoading}
      schemaMissing={schemaMissing}
      forbidden={forbidden}
      error={overviewQuery.isError && !schemaMissing && !forbidden}
      onRetry={() => void overviewQuery.refetch()}
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <MetricCard
          label={t('monitoring.avgLatency')}
          value={
            totals?.averageLatencyMs == null
              ? '—'
              : `${formatNumber(totals.averageLatencyMs)} ${t('monitoring.ms')}`
          }
        />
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
          label={t('monitoring.successful')}
          value={formatNumber(totals?.successful ?? 0)}
          tone="success"
        />
      </div>

      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-sm">
            {t('monitoring.successErrorTitle')}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          <SimpleBarChart
            points={successErrorPoints}
            emptyLabel={t('monitoring.chartEmpty')}
            primaryLabel={t('monitoring.successSeries')}
            secondaryLabel={t('monitoring.errorSeries')}
          />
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
