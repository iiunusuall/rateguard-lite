'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { GatewayEventCategory } from '@rateguard/shared';
import { getProject } from '@/features/projects/api';
import {
  fetchActivity,
  fetchAnalyticsOverview,
  fetchAnalyticsTimeseries,
  fetchErrorBreakdown,
  fetchStatusCodes,
  fetchTopKeys,
  fetchTopUpstreams,
  fetchUtilization,
  type AnalyticsRangePreset,
} from '@/features/analytics/api';
import {
  downloadAnalyticsExport,
  type AnalyticsExportFormat,
} from '@/features/analytics/export';
import { MetricCard } from '@/components/ui/metric-card';
import { SimpleBarChart } from '@/components/ui/simple-chart';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';
import { cn } from '@/lib/utils';

function categoryLabel(
  category: string,
  t: ReturnType<typeof useI18n>['t'],
): string {
  const map: Record<GatewayEventCategory, Parameters<typeof t>[0]> = {
    SUCCESS: 'monitoring.categorySuccess',
    CLIENT_AUTH: 'monitoring.categoryClientAuth',
    RATE_LIMITED: 'monitoring.categoryRateLimited',
    UPSTREAM_ERROR: 'monitoring.categoryUpstream',
    GATEWAY_ERROR: 'monitoring.categoryGateway',
  };
  const key = map[category as GatewayEventCategory];
  return key ? t(key) : category;
}

function formatBucketLabel(iso: string, locale: string) {
  const date = new Date(iso);
  return new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : 'en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
  }).format(date);
}

export default function ProjectMonitoringPage() {
  const params = useParams<{ orgId: string; projectId: string }>();
  const { orgId, projectId } = params;
  const { t, formatNumber, formatDate, locale } = useI18n();
  const [range, setRange] = useState<AnalyticsRangePreset>('24h');
  const [page, setPage] = useState(1);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const projectQuery = useQuery({
    queryKey: ['project', orgId, projectId],
    queryFn: () => getProject(orgId, projectId),
  });

  const overviewQuery = useQuery({
    queryKey: ['analytics', 'overview', orgId, projectId, range],
    queryFn: () => fetchAnalyticsOverview(orgId, projectId, range),
  });

  const timeseriesQuery = useQuery({
    queryKey: ['analytics', 'timeseries', orgId, projectId, range],
    queryFn: () => fetchAnalyticsTimeseries(orgId, projectId, range),
  });

  const statusQuery = useQuery({
    queryKey: ['analytics', 'status', orgId, projectId, range],
    queryFn: () => fetchStatusCodes(orgId, projectId, range),
  });

  const errorsQuery = useQuery({
    queryKey: ['analytics', 'errors', orgId, projectId, range],
    queryFn: () => fetchErrorBreakdown(orgId, projectId, range),
  });

  const keysQuery = useQuery({
    queryKey: ['analytics', 'top-keys', orgId, projectId, range],
    queryFn: () => fetchTopKeys(orgId, projectId, range),
  });

  const upstreamsQuery = useQuery({
    queryKey: ['analytics', 'top-upstreams', orgId, projectId, range],
    queryFn: () => fetchTopUpstreams(orgId, projectId, range),
  });

  const utilizationQuery = useQuery({
    queryKey: ['analytics', 'utilization', orgId, projectId, range],
    queryFn: () => fetchUtilization(orgId, projectId, range),
  });

  const activityQuery = useQuery({
    queryKey: ['analytics', 'activity', orgId, projectId, range, page],
    queryFn: () => fetchActivity(orgId, projectId, range, page),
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

  const schemaMissing =
    overviewQuery.error instanceof ApiError &&
    overviewQuery.error.status === 503;

  const volumePoints = useMemo(
    () =>
      (timeseriesQuery.data?.points ?? []).map((point) => ({
        label: formatBucketLabel(point.timestamp, locale),
        value: point.total,
        secondary: point.failed,
      })),
    [timeseriesQuery.data?.points, locale],
  );

  const successErrorPoints = useMemo(
    () =>
      (timeseriesQuery.data?.points ?? []).map((point) => ({
        label: formatBucketLabel(point.timestamp, locale),
        value: point.successful,
        secondary: point.failed,
      })),
    [timeseriesQuery.data?.points, locale],
  );

  const ranges: Array<{ id: AnalyticsRangePreset; label: string }> = [
    { id: '24h', label: t('monitoring.range24h') },
    { id: '7d', label: t('monitoring.range7d') },
    { id: '30d', label: t('monitoring.range30d') },
  ];

  if (projectQuery.isLoading) {
    return <p className="text-slate-500">{t('project.loading')}</p>;
  }

  if (projectQuery.isError || !projectQuery.data) {
    return <p className="text-red-700">{t('project.unavailable')}</p>;
  }

  const totals = overviewQuery.data?.totals;
  const hasActivity = (totals?.requests ?? 0) > 0;

  return (
    <div className="rg-page">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-slate-500">
            <Link href="/monitoring" className="hover:underline">
              {t('monitoring.backToPicker')}
            </Link>
            {' · '}
            <Link
              href={`/organizations/${orgId}/projects/${projectId}`}
              className="hover:underline"
            >
              {t('monitoring.openProject')}
            </Link>
          </p>
          <h1 className="rg-page-title mt-1">{t('monitoring.title')}</h1>
          <p className="rg-page-subtitle">
            {projectQuery.data.name} — {t('monitoring.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="range">
          {ranges.map((item) => (
            <Button
              key={item.id}
              size="sm"
              variant={range === item.id ? 'default' : 'secondary'}
              onClick={() => {
                setRange(item.id);
                setPage(1);
              }}
            >
              {item.label}
            </Button>
          ))}
        </div>
      </div>

      {overviewQuery.isLoading ? (
        <p className="text-slate-500">{t('monitoring.loading')}</p>
      ) : null}

      {schemaMissing ? (
        <Card>
          <CardContent className="py-6 text-sm text-amber-800">
            {t('monitoring.schemaMissing')}
          </CardContent>
        </Card>
      ) : null}

      {overviewQuery.isError && !schemaMissing ? (
        <p className="text-red-700">{t('monitoring.loadFailed')}</p>
      ) : null}

      {!schemaMissing ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('monitoring.exportTitle')}</CardTitle>
            <CardDescription>{t('monitoring.exportBody')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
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
              <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                {exportMessage}
              </p>
            ) : null}
            {exportError ? (
              <p className="text-sm text-red-700">{exportError}</p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {!overviewQuery.isLoading && !overviewQuery.isError && !hasActivity ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('monitoring.emptyTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-slate-600">{t('monitoring.emptyBody')}</p>
          </CardContent>
        </Card>
      ) : null}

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
          <MetricCard
            label={t('monitoring.gatewayErrors')}
            value={formatNumber(totals.gatewayErrors)}
          />
          <MetricCard
            label={t('monitoring.avgLatency')}
            value={
              totals.averageLatencyMs == null
                ? '—'
                : `${formatNumber(totals.averageLatencyMs)} ${t('monitoring.ms')}`
            }
            hint={
              utilizationQuery.data
                ? `${t('monitoring.utilization')}: ${formatNumber(
                    utilizationQuery.data.utilizationPercent,
                  )}%`
                : undefined
            }
          />
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('monitoring.volumeTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <SimpleBarChart
              points={volumePoints}
              emptyLabel={t('monitoring.chartEmpty')}
              primaryLabel={t('monitoring.volumePrimary')}
              secondaryLabel={t('monitoring.volumeSecondary')}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('monitoring.successErrorTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <SimpleBarChart
              points={successErrorPoints}
              emptyLabel={t('monitoring.chartEmpty')}
              primaryLabel={t('monitoring.successSeries')}
              secondaryLabel={t('monitoring.errorSeries')}
            />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('monitoring.statusTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {(statusQuery.data?.items.length ?? 0) === 0 ? (
              <p className="text-sm text-slate-500">{t('monitoring.chartEmpty')}</p>
            ) : (
              statusQuery.data?.items.map((item) => (
                <div
                  key={item.statusCode}
                  className="flex items-center justify-between text-sm"
                >
                  <span className="ltr-isolate font-mono text-slate-700">
                    {item.statusCode}
                  </span>
                  <span className="tabular-nums text-slate-900">
                    {formatNumber(item.count)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('monitoring.errorsTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {(errorsQuery.data?.items.length ?? 0) === 0 ? (
              <p className="text-sm text-slate-500">{t('monitoring.chartEmpty')}</p>
            ) : (
              errorsQuery.data?.items.map((item) => (
                <div
                  key={item.category}
                  className="flex items-center justify-between text-sm"
                >
                  <span>{categoryLabel(item.category, t)}</span>
                  <span className="tabular-nums text-slate-900">
                    {formatNumber(item.count)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('monitoring.topKeysTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {(keysQuery.data?.items.length ?? 0) === 0 ? (
              <p className="text-sm text-slate-500">{t('monitoring.chartEmpty')}</p>
            ) : (
              keysQuery.data?.items.map((item) => (
                <div
                  key={item.apiKeyId ?? item.name}
                  className="flex items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">
                      {item.name}
                    </p>
                    {item.keyPrefix ? (
                      <p className="font-mono text-xs text-slate-500 ltr-isolate">
                        {item.keyPrefix}…
                      </p>
                    ) : null}
                  </div>
                  <span className="shrink-0 tabular-nums">
                    {formatNumber(item.requests)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('monitoring.topUpstreamsTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {(upstreamsQuery.data?.items.length ?? 0) === 0 ? (
              <p className="text-sm text-slate-500">{t('monitoring.chartEmpty')}</p>
            ) : (
              upstreamsQuery.data?.items.map((item) => (
                <div
                  key={item.upstreamId ?? item.name}
                  className="flex items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">
                      {item.name}
                    </p>
                    {item.slug ? (
                      <p className="font-mono text-xs text-slate-500 ltr-isolate">
                        {item.slug}
                      </p>
                    ) : null}
                  </div>
                  <span className="shrink-0 tabular-nums">
                    {formatNumber(item.requests)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('monitoring.activityTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          {(activityQuery.data?.items.length ?? 0) === 0 ? (
            <p className="text-sm text-slate-500">
              {t('monitoring.activityEmpty')}
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="min-w-full text-start text-sm">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-2 py-2 font-medium">
                        {t('monitoring.time')}
                      </th>
                      <th className="px-2 py-2 font-medium">
                        {t('monitoring.method')}
                      </th>
                      <th className="px-2 py-2 font-medium">
                        {t('monitoring.path')}
                      </th>
                      <th className="px-2 py-2 font-medium">
                        {t('monitoring.status')}
                      </th>
                      <th className="px-2 py-2 font-medium">
                        {t('monitoring.category')}
                      </th>
                      <th className="px-2 py-2 font-medium">
                        {t('monitoring.latency')}
                      </th>
                      <th className="px-2 py-2 font-medium">
                        {t('monitoring.key')}
                      </th>
                      <th className="px-2 py-2 font-medium">
                        {t('monitoring.upstream')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {activityQuery.data?.items.map((item) => (
                      <tr
                        key={item.id}
                        className="border-b border-slate-100 text-slate-800"
                      >
                        <td className="whitespace-nowrap px-2 py-2">
                          {formatDate(item.createdAt)}
                        </td>
                        <td className="px-2 py-2 font-mono text-xs ltr-isolate">
                          {item.method}
                        </td>
                        <td className="max-w-[12rem] truncate px-2 py-2 font-mono text-xs ltr-isolate">
                          {item.path}
                        </td>
                        <td
                          className={cn(
                            'px-2 py-2 tabular-nums',
                            item.statusCode >= 400
                              ? 'text-red-700'
                              : 'text-emerald-700',
                          )}
                        >
                          {item.statusCode}
                        </td>
                        <td className="px-2 py-2">
                          {categoryLabel(item.category, t)}
                        </td>
                        <td className="px-2 py-2 tabular-nums ltr-isolate">
                          {item.latencyMs == null
                            ? '—'
                            : `${formatNumber(item.latencyMs)} ${t('monitoring.ms')}`}
                        </td>
                        <td className="px-2 py-2">
                          {item.apiKey ? (
                            <span className="ltr-isolate">
                              {item.apiKey.name}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-2 py-2">
                          {item.upstream?.slug ?? item.upstreamSlug ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 flex items-center justify-between gap-3">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {t('monitoring.previous')}
                </Button>
                <p className="text-sm text-slate-500">
                  {t('monitoring.page', { page })}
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
          )}
        </CardContent>
      </Card>
    </div>
  );
}
