'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AnalyticsSectionShell,
  AnalyticsWorkspaceProvider,
  useAnalyticsSectionContext,
} from '@/features/analytics/analytics-section-shell';
import {
  fetchActivity,
  fetchAnalyticsOverview,
  fetchAnalyticsTimeseries,
} from '@/features/analytics/api';
import {
  downloadAnalyticsExport,
  type AnalyticsExportFormat,
} from '@/features/analytics/export';
import { resolveActivityPanelState } from '@/features/analytics/analytics-feedback';
import { formatBucketLabel } from '@/features/analytics/labels';
import { MetricCard } from '@/components/ui/metric-card';
import { TrafficTimeseriesChart } from '@/components/ui/traffic-chart';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { categoryLabel } from '@/features/analytics/labels';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';
import { Skeleton } from '@/components/ui/skeleton';

function TrafficOverviewContent() {
  const { t, formatNumber, formatDate, locale } = useI18n();
  const { orgId, projectId, range, analyticsAllowed, contextReady } =
    useAnalyticsSectionContext();
  const [page, setPage] = useState(1);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [orgId, projectId, range]);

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
  const activityQuery = useQuery({
    queryKey: ['analytics', 'activity', orgId, projectId, range, page],
    queryFn: () => fetchActivity(orgId, projectId, range, page),
    enabled: contextReady && analyticsAllowed,
  });
  const activityPanel = resolveActivityPanelState({
    isLoading: activityQuery.isLoading,
    isError: activityQuery.isError,
    isSuccess: activityQuery.isSuccess,
    isFetching: activityQuery.isFetching,
    itemCount: activityQuery.data?.items.length ?? 0,
  });

  const exportMutation = useMutation({
    mutationFn: (format: AnalyticsExportFormat) =>
      downloadAnalyticsExport({ orgId, projectId, range, format }),
    onSuccess: (result) => {
      setExportError(null);
      if (result.returned === 0) {
        setExportMessage(t('monitoring.exportEmpty'));
        return;
      }
      setExportMessage(
        t(
          result.truncated
            ? 'monitoring.exportTruncated'
            : 'monitoring.exportSuccess',
          { count: String(result.returned) },
        ),
      );
    },
    onError: (err) => {
      setExportMessage(null);
      setExportError(
        err instanceof ApiError ? err.message : t('monitoring.exportFailed'),
      );
    },
  });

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

  const schemaMissing =
    overviewQuery.error instanceof ApiError && overviewQuery.error.status === 503;
  const forbidden =
    overviewQuery.error instanceof ApiError && overviewQuery.error.status === 403;
  const totals = overviewQuery.data?.totals;

  return (
    <AnalyticsSectionShell
      title={t('analyticsNav.traffic')}
      description={t('analyticsNav.trafficDescription')}
      helpArticleId="feat-analytics"
      loading={overviewQuery.isLoading || timeseriesQuery.isLoading}
      schemaMissing={schemaMissing}
      forbidden={forbidden}
      error={overviewQuery.isError && !schemaMissing && !forbidden}
      onRetry={() => void overviewQuery.refetch()}
    >
      {totals ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label={t('monitoring.requests')}
            value={formatNumber(totals.requests)}
          />
          <MetricCard
            label={t('monitoring.successful')}
            value={formatNumber(totals.successful)}
            tone="success"
          />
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
        </div>
      ) : null}

      <Card className="min-w-0">
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-sm">{t('monitoring.volumeTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-sm">{t('monitoring.exportTitle')}</CardTitle>
          <CardDescription>{t('monitoring.exportBody')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-0">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={exportMutation.isPending}
              onClick={() => exportMutation.mutate('csv')}
            >
              {exportMutation.isPending
                ? t('monitoring.exporting')
                : t('monitoring.exportCsv')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={exportMutation.isPending}
              onClick={() => exportMutation.mutate('json')}
            >
              {exportMutation.isPending
                ? t('monitoring.exporting')
                : t('monitoring.exportJson')}
            </Button>
          </div>
          {exportMessage ? (
            <p className="rounded-lg border border-success/40 bg-success-soft px-3 py-2 text-sm text-success">
              {exportMessage}
            </p>
          ) : null}
          {exportError ? (
            <p className="text-sm text-danger">{exportError}</p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-sm">{t('monitoring.activityTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          {activityPanel === 'loading' ? (
            <div className="space-y-2" aria-hidden>
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : null}
          {activityPanel === 'error' ? (
            <div className="space-y-3 py-4">
              <p className="text-center text-sm text-danger">
                {t('monitoring.loadFailed')}
              </p>
              <div className="flex justify-center">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void activityQuery.refetch()}
                >
                  {t('dashboard.retry')}
                </Button>
              </div>
            </div>
          ) : null}
          {activityPanel === 'empty' ? (
            <p className="py-6 text-center text-sm text-muted">
              {t('monitoring.activityEmpty')}
            </p>
          ) : null}
          {activityPanel === 'rows' ? (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('monitoring.time')}</TableHead>
                    <TableHead>{t('monitoring.method')}</TableHead>
                    <TableHead>{t('monitoring.path')}</TableHead>
                    <TableHead>{t('monitoring.upstream')}</TableHead>
                    <TableHead>{t('monitoring.status')}</TableHead>
                    <TableHead>{t('monitoring.category')}</TableHead>
                    <TableHead>{t('monitoring.latency')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {activityQuery.data?.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="whitespace-nowrap">
                        {formatDate(item.createdAt)}
                      </TableCell>
                      <TableCell>
                        <span className="ltr-isolate font-medium">
                          {item.method}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="ltr-isolate break-all">{item.path}</span>
                      </TableCell>
                      <TableCell>
                        <span className="ltr-isolate break-all">
                          {item.upstream?.slug ?? item.upstreamSlug ?? '—'}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            item.statusCode >= 500
                              ? 'danger'
                              : item.statusCode >= 400
                                ? 'warning'
                                : 'success'
                          }
                        >
                          {item.statusCode}
                        </Badge>
                      </TableCell>
                      <TableCell>{categoryLabel(item.category, t)}</TableCell>
                      <TableCell>
                        {item.latencyMs == null
                          ? '—'
                          : `${formatNumber(item.latencyMs)} ${t('monitoring.ms')}`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="mt-4 flex items-center justify-between gap-3">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {t('monitoring.previous')}
                </Button>
                <p className="text-sm text-muted">
                  {t('monitoring.page', { page: String(page) })}
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={
                    !activityQuery.data ||
                    page * activityQuery.data.pageSize >=
                      activityQuery.data.total
                  }
                  onClick={() => setPage((p) => p + 1)}
                >
                  {t('monitoring.next')}
                </Button>
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>
    </AnalyticsSectionShell>
  );
}

export default function TrafficOverviewPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <AnalyticsWorkspaceProvider>
        <TrafficOverviewContent />
      </AnalyticsWorkspaceProvider>
    </Suspense>
  );
}
