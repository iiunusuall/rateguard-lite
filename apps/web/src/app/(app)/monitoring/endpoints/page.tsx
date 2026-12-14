'use client';

import { Suspense, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AnalyticsEndpointSort } from '@rateguard/shared';
import {
  AnalyticsSectionShell,
  AnalyticsWorkspaceProvider,
  useAnalyticsSectionContext,
} from '@/features/analytics/analytics-section-shell';
import {
  fetchEndpointAggregates,
  fetchStatusCodes,
} from '@/features/analytics/api';
import { MetricCard } from '@/components/ui/metric-card';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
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

function EndpointsContent() {
  const { t, formatNumber } = useI18n();
  const { orgId, projectId, range, analyticsAllowed, contextReady } =
    useAnalyticsSectionContext();
  const [sortBy, setSortBy] = useState<AnalyticsEndpointSort>('requests');
  const scope = JSON.stringify([orgId, projectId, range, sortBy]);
  const [cursor, setCursor] = useState({ scope, page: 1 });
  // Derive page 1 synchronously on context changes, before issuing a query.
  const page = cursor.scope === scope ? cursor.page : 1;
  const pageSize = 20;
  const queryScope = ['analytics', 'endpoints', orgId, projectId, range] as const;

  useEffect(() => {
    setCursor((current) => current.scope === scope ? current : { scope, page: 1 });
  }, [scope]);

  const statusQuery = useQuery({
    queryKey: ['analytics', 'status', orgId, projectId, range],
    queryFn: () => fetchStatusCodes(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
  });
  const endpointsQuery = useQuery({
    queryKey: [...queryScope, sortBy, page, pageSize],
    queryFn: () =>
      fetchEndpointAggregates(orgId, projectId, range, page, pageSize, sortBy),
    enabled: contextReady && analyticsAllowed,
    // Preserve only same-scope metadata during a sort/page change. Rendering
    // below withholds placeholder rows so stale results never look current.
    placeholderData: (previous, previousQuery) =>
      queryScope.every((part, index) => previousQuery?.queryKey[index] === part)
        ? previous
        : undefined,
  });

  const schemaMissing =
    endpointsQuery.error instanceof ApiError &&
    endpointsQuery.error.status === 503;
  const forbidden =
    endpointsQuery.error instanceof ApiError &&
    endpointsQuery.error.status === 403;

  const items = endpointsQuery.isPlaceholderData ? [] : endpointsQuery.data?.items ?? [];
  const total = endpointsQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const loadingRows = endpointsQuery.isPlaceholderData || endpointsQuery.isPending;
  const ms = t('monitoring.ms');
  const top = endpointsQuery.data?.mostRequestedEndpoint;

  useEffect(() => {
    if (endpointsQuery.isSuccess && !endpointsQuery.isPlaceholderData && page > totalPages) {
      setCursor({ scope, page: totalPages });
    }
  }, [endpointsQuery.isSuccess, endpointsQuery.isPlaceholderData, page, scope, totalPages]);

  const retry = () => {
    void statusQuery.refetch();
    void endpointsQuery.refetch();
  };

  return (
    <AnalyticsSectionShell
      title={t('analyticsNav.endpoints')}
      description={t('analyticsNav.endpointsDescription')}
      helpArticleId="feat-analytics"
      loading={
        (statusQuery.isLoading || endpointsQuery.isLoading) &&
        !endpointsQuery.data
      }
      schemaMissing={schemaMissing}
      forbidden={forbidden}
      error={endpointsQuery.isError && !schemaMissing && !forbidden}
      onRetry={retry}
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label={t('monitoring.endpointGroups')}
          value={formatNumber(total)}
        />
        <MetricCard
          label={t('monitoring.mostRequestedEndpoint')}
          value={top ? `\u2066${top.method} ${top.path}\u2069` : '—'}
          className="break-all"
          hint={
            top
              ? t('monitoring.requestsCount').replace(
                  '{count}',
                  formatNumber(top.total),
                )
              : undefined
          }
        />
        <MetricCard
          label={t('monitoring.mostRequestedAvgLatency')}
          value={formatLatency(top?.averageLatencyMs, formatNumber, ms)}
        />
        <MetricCard
          label={t('monitoring.mostRequestedP95Latency')}
          value={formatLatency(top?.p95LatencyMs, formatNumber, ms)}
        />
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        <Card className="min-w-0 xl:col-span-1">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm">{t('monitoring.statusTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 p-4 pt-0">
            {(statusQuery.data?.items.length ?? 0) === 0 ? (
              <p className="text-sm text-muted">{t('monitoring.chartEmpty')}</p>
            ) : (
              statusQuery.data?.items.map((item) => (
                <div
                  key={item.statusCode}
                  className="flex items-center justify-between text-sm"
                >
                  <span className="ltr-isolate font-mono text-foreground">
                    {item.statusCode}
                  </span>
                  <span className="tabular-nums text-foreground">
                    {formatNumber(item.count)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 xl:col-span-2">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 p-4 pb-2">
            <CardTitle className="text-sm">
              {t('monitoring.endpointsTableTitle')}
            </CardTitle>
            <div className="flex flex-wrap items-end gap-3">
              <div className="grid gap-1">
                <Label htmlFor="endpoint-sort">{t('monitoring.endpointSort')}</Label>
                <Select
                  id="endpoint-sort"
                  value={sortBy}
                  onChange={(event) => {
                    const value = event.target.value as AnalyticsEndpointSort;
                    setSortBy(value);
                    setCursor({ scope: JSON.stringify([orgId, projectId, range, value]), page: 1 });
                  }}
                >
                  <option value="requests">{t('monitoring.endpointSortRequests')}</option>
                  <option value="failures">{t('monitoring.endpointSortFailures')}</option>
                  <option value="p95">{t('monitoring.endpointSortP95')}</option>
                </Select>
              </div>
            </div>
            <p className="text-xs text-muted">
              {t('monitoring.page').replace('{page}', formatNumber(page))}
              {total > 0
                ? ` · ${formatNumber(total)} ${t('monitoring.endpointGroups').toLowerCase()}`
                : ''}
            </p>
          </CardHeader>
          <CardContent className="p-4 pt-0" aria-busy={loadingRows}>
            {loadingRows ? (
              <p role="status" className="py-6 text-center text-sm text-muted">
                {t('monitoring.endpointsLoading')}
              </p>
            ) : items.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted">
                {t('monitoring.chartEmpty')}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('monitoring.method')}</TableHead>
                      <TableHead>{t('monitoring.path')}</TableHead>
                      <TableHead aria-sort={sortBy === 'requests' ? 'descending' : undefined}>
                        {t('monitoring.requests')}
                      </TableHead>
                      <TableHead>{t('monitoring.successful')}</TableHead>
                      <TableHead aria-sort={sortBy === 'failures' ? 'descending' : undefined}>
                        {t('monitoring.failed')}
                      </TableHead>
                      <TableHead>{t('monitoring.rateLimited')}</TableHead>
                      <TableHead>{t('monitoring.avgLatency')}</TableHead>
                      <TableHead aria-sort={sortBy === 'p95' ? 'descending' : undefined}>
                        {t('monitoring.p95Latency')}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((row) => (
                      <TableRow key={`${row.method}-${row.path}`}>
                        <TableCell>
                          <span className="ltr-isolate font-medium">
                            {row.method}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="ltr-isolate break-all">
                            {row.path}
                          </span>
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {formatNumber(row.total)}
                        </TableCell>
                        <TableCell className="tabular-nums text-success">
                          {formatNumber(row.successful)}
                        </TableCell>
                        <TableCell className="tabular-nums text-danger">
                          {formatNumber(row.failed)}
                        </TableCell>
                        <TableCell className="tabular-nums text-warning">
                          {formatNumber(row.rateLimited)}
                        </TableCell>
                        <TableCell className="tabular-nums whitespace-nowrap">
                          {formatLatency(
                            row.averageLatencyMs,
                            formatNumber,
                            ms,
                          )}
                        </TableCell>
                        <TableCell className="tabular-nums whitespace-nowrap">
                          {formatLatency(row.p95LatencyMs, formatNumber, ms)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {totalPages > 1 ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1 || endpointsQuery.isFetching}
                  onClick={() => setCursor({ scope, page: Math.max(1, page - 1) })}
                >
                  {t('monitoring.previous')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page >= totalPages || endpointsQuery.isFetching}
                  onClick={() =>
                    setCursor({ scope, page: Math.min(totalPages, page + 1) })
                  }
                >
                  {t('monitoring.next')}
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </AnalyticsSectionShell>
  );
}

export default function EndpointsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <AnalyticsWorkspaceProvider>
        <EndpointsContent />
      </AnalyticsWorkspaceProvider>
    </Suspense>
  );
}
