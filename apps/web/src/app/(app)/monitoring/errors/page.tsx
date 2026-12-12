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
  fetchErrorBreakdown,
} from '@/features/analytics/api';
import {
  categoryLabel,
  formatBucketLabel,
} from '@/features/analytics/labels';
import { MetricCard } from '@/components/ui/metric-card';
import { SimpleBarChart } from '@/components/ui/simple-chart';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';

function ErrorsContent() {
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
  const errorsQuery = useQuery({
    queryKey: ['analytics', 'errors', orgId, projectId, range],
    queryFn: () => fetchErrorBreakdown(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
  });

  const errorPoints = useMemo(
    () =>
      (timeseriesQuery.data?.points ?? []).map((point) => ({
        label: formatBucketLabel(point.timestamp, locale),
        value: point.failed,
        secondary: point.rateLimited,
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
      title={t('analyticsNav.errors')}
      description={t('analyticsNav.errorsDescription')}
      helpArticleId="feat-analytics"
      loading={
        overviewQuery.isLoading ||
        timeseriesQuery.isLoading ||
        errorsQuery.isLoading
      }
      schemaMissing={schemaMissing}
      forbidden={forbidden}
      error={overviewQuery.isError && !schemaMissing && !forbidden}
      onRetry={() => void overviewQuery.refetch()}
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label={t('monitoring.failed')}
          value={formatNumber(totals?.failed ?? 0)}
          tone="danger"
        />
        <MetricCard
          label={t('monitoring.rateLimited')}
          value={formatNumber(totals?.rateLimited ?? 0)}
          tone="warning"
        />
        <MetricCard
          label={t('monitoring.upstreamErrors')}
          value={formatNumber(totals?.upstreamErrors ?? 0)}
          tone="danger"
        />
        <MetricCard
          label={t('monitoring.clientAuthErrors')}
          value={formatNumber(totals?.clientAuthErrors ?? 0)}
          tone="warning"
        />
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm">{t('dashboard.errorTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <SimpleBarChart
              points={errorPoints}
              emptyLabel={t('monitoring.chartEmpty')}
              primaryLabel={t('dashboard.errorPrimary')}
              secondaryLabel={t('dashboard.errorSecondary')}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm">{t('monitoring.errorsTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 p-4 pt-0">
            {(errorsQuery.data?.items.length ?? 0) === 0 ? (
              <p className="text-sm text-muted">{t('monitoring.chartEmpty')}</p>
            ) : (
              errorsQuery.data?.items.map((item) => (
                <div
                  key={item.category}
                  className="flex items-center justify-between text-sm"
                >
                  <span>{categoryLabel(item.category, t)}</span>
                  <span className="tabular-nums text-foreground">
                    {formatNumber(item.count)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </AnalyticsSectionShell>
  );
}

export default function ErrorsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <AnalyticsWorkspaceProvider>
        <ErrorsContent />
      </AnalyticsWorkspaceProvider>
    </Suspense>
  );
}
