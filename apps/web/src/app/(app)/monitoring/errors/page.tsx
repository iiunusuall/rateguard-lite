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
import { ErrorQueryPanel } from '@/features/analytics/error-query-panel';
import { retryErrorPanel } from '@/features/analytics/error-panel-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/i18n/provider';

function ErrorsContent() {
  const { t, formatNumber, locale } = useI18n();
  const { orgId, projectId, range, analyticsAllowed, contextReady } =
    useAnalyticsSectionContext();

  const overviewQuery = useQuery({
    queryKey: ['analytics', 'overview', orgId, projectId, range],
    queryFn: () => fetchAnalyticsOverview(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
    retry: retryErrorPanel,
  });
  const timeseriesQuery = useQuery({
    queryKey: ['analytics', 'timeseries', orgId, projectId, range],
    queryFn: () => fetchAnalyticsTimeseries(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
    retry: retryErrorPanel,
  });
  const errorsQuery = useQuery({
    queryKey: ['analytics', 'errors', orgId, projectId, range],
    queryFn: () => fetchErrorBreakdown(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
    retry: retryErrorPanel,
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

  const totals = overviewQuery.data?.totals;

  return (
    <AnalyticsSectionShell
      title={t('analyticsNav.errors')}
      description={t('analyticsNav.errorsDescription')}
      helpArticleId="feat-analytics"
    >
      <ErrorQueryPanel title={t('monitoring.errorSummary')} query={overviewQuery}>
        {totals && (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label={t('monitoring.failed')}
              value={formatNumber(totals.failed)}
              tone="danger"
            />
            <MetricCard
              label={t('monitoring.rateLimited')}
              value={formatNumber(totals.rateLimited)}
              tone="warning"
            />
            <MetricCard
              label={t('monitoring.upstreamErrors')}
              value={formatNumber(totals.upstreamErrors)}
              tone="danger"
            />
            <MetricCard
              label={t('monitoring.clientAuthErrors')}
              value={formatNumber(totals.clientAuthErrors)}
              tone="warning"
            />
          </div>
        )}
      </ErrorQueryPanel>

      <div className="grid gap-3 xl:grid-cols-2">
        <ErrorQueryPanel title={t('dashboard.errorTitle')} query={timeseriesQuery}>
          <SimpleBarChart
            points={errorPoints}
            emptyLabel={t('monitoring.chartEmpty')}
            primaryLabel={t('dashboard.errorPrimary')}
            secondaryLabel={t('dashboard.errorSecondary')}
          />
        </ErrorQueryPanel>
        <ErrorQueryPanel title={t('monitoring.errorsTitle')} query={errorsQuery}>
          {(errorsQuery.data?.items.length ?? 0) === 0 ? (
            <p className="text-sm text-muted">{t('monitoring.chartEmpty')}</p>
          ) : (
            <ul className="space-y-2">
              {errorsQuery.data?.items.map((item) => (
                <li
                  key={item.category}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span>{categoryLabel(item.category, t)}</span>
                  <span className="tabular-nums text-foreground">
                    {formatNumber(item.count)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </ErrorQueryPanel>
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
