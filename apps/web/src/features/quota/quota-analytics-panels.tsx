'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { MetricCard } from '@/components/ui/metric-card';
import { SimpleBarChart } from '@/components/ui/simple-chart';
import { TrafficTimeseriesChart } from '@/components/ui/traffic-chart';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useI18n } from '@/i18n/provider';
import {
  fetchAnalyticsOverview,
  fetchAnalyticsTimeseries,
  fetchUtilization,
  type AnalyticsRangePreset,
} from '@/features/analytics/api';
import { formatBucketLabel } from '@/features/analytics/labels';
import { apiKeyUsageHref } from './map-key-usage';
import {
  buildLiveKeySnapshots,
  buildPageKeyDistribution,
  computeRejectionRate,
  distributionSegments,
  mapRejectionRatePoints,
} from './map-quota-analytics';
import {
  formatDurationSeconds,
  maskApiKeyPrefix,
  resetCountdownLabel,
  usageStateTone,
  windowDisplayNameId,
} from './map-overview';
import type { ProjectUsageOverview } from './types';

type QuotaAnalyticsPanelsProps = {
  orgId: string;
  projectId: string;
  range: AnalyticsRangePreset;
  enabled: boolean;
  overview: ProjectUsageOverview | null | undefined;
  overviewLoading: boolean;
};

function DistributionStrip({
  healthy,
  approaching,
  atOrAbove,
  labels,
}: {
  healthy: number;
  approaching: number;
  atOrAbove: number;
  labels: { healthy: string; approaching: string; atOrAbove: string };
}) {
  const total = healthy + approaching + atOrAbove;
  if (total <= 0) {
    return (
      <div className="h-3 w-full rounded-full bg-surface-muted" aria-hidden />
    );
  }
  const pct = (n: number) => `${(n / total) * 100}%`;
  return (
    <div
      className="flex h-3 w-full overflow-hidden rounded-full bg-surface-muted"
      role="img"
      aria-label={`${labels.healthy}: ${healthy}, ${labels.approaching}: ${approaching}, ${labels.atOrAbove}: ${atOrAbove}`}
    >
      {healthy > 0 ? (
        <span className="bg-success" style={{ width: pct(healthy) }} />
      ) : null}
      {approaching > 0 ? (
        <span className="bg-warning" style={{ width: pct(approaching) }} />
      ) : null}
      {atOrAbove > 0 ? (
        <span className="bg-danger" style={{ width: pct(atOrAbove) }} />
      ) : null}
    </div>
  );
}

export function QuotaAnalyticsPanels({
  orgId,
  projectId,
  range,
  enabled,
  overview,
  overviewLoading,
}: QuotaAnalyticsPanelsProps) {
  const { t, formatNumber, locale } = useI18n();

  const timeseriesQuery = useQuery({
    queryKey: ['analytics', 'timeseries', orgId, projectId, range],
    queryFn: () => fetchAnalyticsTimeseries(orgId, projectId, range),
    enabled,
  });
  const utilizationQuery = useQuery({
    queryKey: ['analytics', 'utilization', orgId, projectId, range],
    queryFn: () => fetchUtilization(orgId, projectId, range),
    enabled,
  });
  const analyticsOverviewQuery = useQuery({
    queryKey: ['analytics', 'overview', orgId, projectId, range],
    queryFn: () => fetchAnalyticsOverview(orgId, projectId, range),
    enabled,
  });

  const distribution = useMemo(
    () => buildPageKeyDistribution(overview),
    [overview],
  );
  const segments = distributionSegments(distribution);
  const snapshots = useMemo(
    () => buildLiveKeySnapshots(overview),
    [overview],
  );

  const volumePoints = useMemo(
    () =>
      (timeseriesQuery.data?.points ?? []).map((point) => ({
        timestamp: point.timestamp,
        label: formatBucketLabel(point.timestamp, locale),
        total: point.total,
        successful: point.successful,
        failed: point.failed,
        rateLimited: point.rateLimited,
      })),
    [timeseriesQuery.data?.points, locale],
  );

  const rejectionPoints = useMemo(
    () =>
      mapRejectionRatePoints(timeseriesQuery.data?.points, (timestamp) =>
        formatBucketLabel(timestamp, locale),
      ),
    [timeseriesQuery.data?.points, locale],
  );

  const rejectionBarPoints = useMemo(
    () =>
      rejectionPoints
        .filter((point) => point.rejectionPercent != null)
        .map((point) => ({
          label: point.label,
          value: point.rejectionPercent as number,
        })),
    [rejectionPoints],
  );

  const rejectionRate = computeRejectionRate(
    utilizationQuery.data?.requests,
    utilizationQuery.data?.rateLimited,
  );

  const durationLabels = {
    unavailable: t('quota.unavailable'),
    seconds: (n: number) => t('quota.durationSeconds', { n: formatNumber(n) }),
    minutes: (n: number) => t('quota.durationMinutes', { n: formatNumber(n) }),
    hours: (n: number) => t('quota.durationHours', { n: formatNumber(n) }),
    days: (n: number) => t('quota.durationDays', { n: formatNumber(n) }),
  };

  const resetLabels = {
    unavailable: t('quota.unavailable'),
    now: t('quota.resetNow'),
    inSeconds: (n: number) => t('quota.resetInSeconds', { n: formatNumber(n) }),
    inMinutes: (n: number) => t('quota.resetInMinutes', { n: formatNumber(n) }),
    inHours: (n: number) => t('quota.resetInHours', { n: formatNumber(n) }),
  };

  const analyticsSchemaMissing =
    (timeseriesQuery.error instanceof ApiError &&
      timeseriesQuery.error.status === 503) ||
    (analyticsOverviewQuery.error instanceof ApiError &&
      analyticsOverviewQuery.error.status === 503);

  const retryHistorical = () => {
    void timeseriesQuery.refetch();
    void utilizationQuery.refetch();
    void analyticsOverviewQuery.refetch();
  };

  return (
    <div className="space-y-4">
      <section aria-labelledby="quota-live-viz" className="space-y-3">
        <div>
          <h2
            id="quota-live-viz"
            className="text-sm font-semibold text-foreground"
          >
            {t('quotaAnalytics.liveSectionTitle')}
          </h2>
          <p className="mt-1 text-xs text-muted">
            {t('quotaAnalytics.liveSectionBody')}
          </p>
        </div>

        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm">
              {t('quotaAnalytics.distributionTitle')}
            </CardTitle>
            <CardDescription>
              {distribution.scope === 'page'
                ? t('quotaAnalytics.distributionPageScope')
                : t('quotaAnalytics.distributionUnavailable')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 p-4 pt-0">
            {overviewLoading ? (
              <Skeleton className="h-16 w-full" />
            ) : segments ? (
              <>
                <DistributionStrip
                  healthy={segments[0].count}
                  approaching={segments[1].count}
                  atOrAbove={segments[2].count}
                  labels={{
                    healthy: t('quotaAnalytics.distHealthy'),
                    approaching: t('quotaAnalytics.distApproaching'),
                    atOrAbove: t('quotaAnalytics.distAtOrAbove'),
                  }}
                />
                <div className="grid gap-2 sm:grid-cols-3">
                  <MetricCard
                    label={t('quotaAnalytics.distHealthy')}
                    value={formatNumber(segments[0].count)}
                    hint={t('quota.scopePage')}
                    tone="success"
                  />
                  <MetricCard
                    label={t('quotaAnalytics.distApproaching')}
                    value={formatNumber(segments[1].count)}
                    hint={t('quota.scopePage')}
                    tone="warning"
                  />
                  <MetricCard
                    label={t('quotaAnalytics.distAtOrAbove')}
                    value={formatNumber(segments[2].count)}
                    hint={t('quota.scopePage')}
                    tone="danger"
                  />
                </div>
              </>
            ) : (
              <p className="py-4 text-center text-sm text-muted">
                {t('quotaAnalytics.distributionEmpty')}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm">
              {t('quotaAnalytics.snapshotsTitle')}
            </CardTitle>
            <CardDescription>
              {t('quotaAnalytics.snapshotsBody')}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            {overviewLoading ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {Array.from({ length: 2 }).map((_, index) => (
                  <Skeleton key={index} className="h-28 w-full" />
                ))}
              </div>
            ) : snapshots.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted">
                {t('quotaAnalytics.snapshotsEmpty')}
              </p>
            ) : (
              <ul className="grid gap-3 lg:grid-cols-2">
                {snapshots.map((snap) => {
                  const tone = usageStateTone(snap.state);
                  const windowName =
                    snap.windowId == null
                      ? t('quota.unavailable')
                      : t(
                          windowDisplayNameId(
                            snap.windowId,
                          ) as Parameters<typeof t>[0],
                        );
                  return (
                    <li
                      key={snap.apiKeyId}
                      className="rg-surface space-y-2 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            href={apiKeyUsageHref(snap.apiKeyId, {
                              from: 'quota',
                              orgId,
                              projectId,
                              name: snap.name,
                            })}
                            className="truncate font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]"
                          >
                            {snap.name}
                          </Link>
                          <p className="font-mono text-xs text-muted ltr-isolate">
                            {maskApiKeyPrefix(snap.keyPrefix)}
                          </p>
                        </div>
                        <Badge
                          variant={
                            tone === 'danger'
                              ? 'danger'
                              : tone === 'warning'
                                ? 'warning'
                                : tone === 'success'
                                  ? 'success'
                                  : 'secondary'
                          }
                        >
                          {snap.status !== 'ACTIVE'
                            ? t('quota.keyStatusRevoked')
                            : snap.state === 'approaching'
                              ? t('quota.stateApproaching')
                              : snap.state === 'critical'
                                ? t('quota.stateCritical')
                                : snap.state === 'exceeded'
                                  ? t('quota.stateExceeded')
                                  : t('quota.stateNormal')}
                        </Badge>
                      </div>
                      {snap.source === 'none' ? (
                        <p className="text-xs text-muted">
                          {snap.status !== 'ACTIVE'
                            ? t('quota.emptyRevoked')
                            : t('quotaAnalytics.snapshotNoWindow')}
                        </p>
                      ) : (
                        <>
                          <p className="text-xs text-muted">
                            {windowName}
                            {snap.windowSeconds != null
                              ? ` · ${formatDurationSeconds(snap.windowSeconds, durationLabels)}`
                              : ''}
                            {snap.source === 'quota'
                              ? ` · ${t('quotaAnalytics.snapshotQuota')}`
                              : ` · ${t('quotaAnalytics.snapshotTightest')}`}
                          </p>
                          <div className="grid grid-cols-3 gap-2 text-xs">
                            <div>
                              <p className="text-muted">{t('quota.colUsed')}</p>
                              <p className="tabular-nums text-foreground">
                                {snap.used == null
                                  ? t('quota.valueUnavailable')
                                  : formatNumber(snap.used)}
                              </p>
                            </div>
                            <div>
                              <p className="text-muted">
                                {t('quota.colQuotaLimit')}
                              </p>
                              <p className="tabular-nums text-foreground">
                                {snap.limit == null
                                  ? t('quota.valueUnavailable')
                                  : formatNumber(snap.limit)}
                              </p>
                            </div>
                            <div>
                              <p className="text-muted">
                                {t('quota.colRemaining')}
                              </p>
                              <p className="tabular-nums text-foreground">
                                {snap.remaining == null
                                  ? t('quota.valueUnavailable')
                                  : formatNumber(snap.remaining)}
                              </p>
                            </div>
                          </div>
                          <div className="space-y-1">
                            <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
                              <div
                                className={cn(
                                  'h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none',
                                  tone === 'danger'
                                    ? 'bg-danger'
                                    : tone === 'warning'
                                      ? 'bg-warning'
                                      : 'bg-primary',
                                )}
                                style={{
                                  width:
                                    snap.percent == null
                                      ? '0%'
                                      : `${Math.min(100, snap.percent)}%`,
                                }}
                              />
                            </div>
                            <p className="text-[11px] text-muted">
                              {snap.percent == null
                                ? t('quota.unavailable')
                                : t('quota.usagePercent', {
                                    n: formatNumber(snap.percent),
                                  })}
                              {' · '}
                              {t('quota.colReset')}:{' '}
                              {resetCountdownLabel(
                                snap.resetSeconds,
                                resetLabels,
                              )}
                            </p>
                          </div>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="quota-historical-viz" className="space-y-3">
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2
              id="quota-historical-viz"
              className="text-sm font-semibold text-foreground"
            >
              {t('quotaAnalytics.historicalSectionTitle')}
            </h2>
            <p className="mt-1 text-xs text-muted">
              {t('quotaAnalytics.historicalSectionBody')}
            </p>
          </div>
          {(timeseriesQuery.isError ||
            utilizationQuery.isError ||
            analyticsOverviewQuery.isError) &&
          !analyticsSchemaMissing ? (
            <Button size="sm" variant="secondary" onClick={retryHistorical}>
              {t('quota.retry')}
            </Button>
          ) : null}
        </div>

        {analyticsSchemaMissing ? (
          <div
            role="status"
            className="rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning"
          >
            {t('monitoring.schemaMissing')}
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label={t('monitoring.requests')}
            value={
              analyticsOverviewQuery.data
                ? formatNumber(analyticsOverviewQuery.data.totals.requests)
                : analyticsOverviewQuery.isLoading
                  ? '…'
                  : t('quota.valueUnavailable')
            }
            hint={t('quotaAnalytics.historicalHint')}
          />
          <MetricCard
            label={t('monitoring.rateLimited')}
            value={
              analyticsOverviewQuery.data
                ? formatNumber(analyticsOverviewQuery.data.totals.rateLimited)
                : analyticsOverviewQuery.isLoading
                  ? '…'
                  : t('quota.valueUnavailable')
            }
            hint={t('quotaAnalytics.historicalHint')}
            tone="warning"
          />
          <MetricCard
            label={t('quotaAnalytics.rejectionRate')}
            value={
              rejectionRate == null
                ? t('quota.valueUnavailable')
                : t('quota.usagePercent', { n: formatNumber(rejectionRate) })
            }
            hint={
              utilizationQuery.data
                ? `${formatNumber(utilizationQuery.data.rateLimited)} / ${formatNumber(utilizationQuery.data.requests)}`
                : t('quotaAnalytics.rejectionRateHint')
            }
            tone="warning"
          />
          <MetricCard
            label={t('quotaAnalytics.rejectionNoteLabel')}
            value={t('quotaAnalytics.rejectionNoteValue')}
            hint={t('quotaAnalytics.rejectionNoteHint')}
          />
        </div>

        <Card className="min-w-0">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm">
              {t('quotaAnalytics.volumeChartTitle')}
            </CardTitle>
            <CardDescription>
              {t('quotaAnalytics.volumeChartBody')}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            {timeseriesQuery.isLoading ? (
              <Skeleton className="h-52 w-full" />
            ) : timeseriesQuery.isError ? (
              <p className="py-8 text-center text-sm text-muted">
                {t('monitoring.loadFailed')}
              </p>
            ) : (
              <TrafficTimeseriesChart
                points={volumePoints}
                emptyLabel={t('monitoring.chartEmpty')}
                rangeFrom={timeseriesQuery.data?.range?.from}
                rangeTo={timeseriesQuery.data?.range?.to}
                bucketHours={timeseriesQuery.data?.bucketHours}
                labels={{
                  total: t('monitoring.volumePrimary'),
                  successful: t('monitoring.successful'),
                  failed: t('monitoring.failed'),
                  rateLimited: t('monitoring.rateLimited'),
                }}
                height={200}
              />
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm">
              {t('quotaAnalytics.rejectionChartTitle')}
            </CardTitle>
            <CardDescription>
              {t('quotaAnalytics.rejectionChartBody')}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            {timeseriesQuery.isLoading ? (
              <Skeleton className="h-52 w-full" />
            ) : (
              <SimpleBarChart
                points={rejectionBarPoints}
                emptyLabel={t('quotaAnalytics.rejectionChartEmpty')}
                primaryLabel={t('quotaAnalytics.rejectionRate')}
                height={180}
              />
            )}
          </CardContent>
        </Card>

        <p className="text-xs text-muted">
          {t('quotaAnalytics.omittedTopKeys')}
        </p>
      </section>
    </div>
  );
}
