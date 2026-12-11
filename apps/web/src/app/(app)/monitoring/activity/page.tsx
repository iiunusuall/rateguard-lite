'use client';

import { Suspense, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AnalyticsSectionShell,
  AnalyticsWorkspaceProvider,
  useAnalyticsSectionContext,
} from '@/features/analytics/analytics-section-shell';
import { fetchActivity } from '@/features/analytics/api';
import {
  formatActivityApiKeyLabel,
  formatActivityUpstreamLabel,
} from '@/features/analytics/activity-display';
import { keepActivityPlaceholder } from '@/features/analytics/activity-placeholder';
import { categoryLabel } from '@/features/analytics/labels';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';

function ActivityCenterContent() {
  const { t, formatNumber, formatDate } = useI18n();
  const { orgId, projectId, range, analyticsAllowed, contextReady } =
    useAnalyticsSectionContext();
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [orgId, projectId, range]);

  const activityQuery = useQuery({
    queryKey: ['analytics', 'activity', orgId, projectId, range, page],
    queryFn: () => fetchActivity(orgId, projectId, range, page),
    enabled: contextReady && analyticsAllowed,
    // Keep previous rows only for pagination within the same org/project/range
    // (RG-2026-09). Cross-tenant or filter changes must not reuse stale rows.
    placeholderData: (previous, previousQuery) =>
      keepActivityPlaceholder({
        previousData: previous,
        previousQueryKey: previousQuery?.queryKey,
        orgId,
        projectId,
        range,
      }),
  });

  const schemaMissing =
    activityQuery.error instanceof ApiError && activityQuery.error.status === 503;
  const forbidden =
    activityQuery.error instanceof ApiError && activityQuery.error.status === 403;
  const items = activityQuery.data?.items ?? [];
  const initialLoading = activityQuery.isLoading && !activityQuery.data;
  const showEmpty =
    activityQuery.isSuccess &&
    items.length === 0 &&
    !activityQuery.isFetching &&
    !activityQuery.isPlaceholderData;

  return (
    <AnalyticsSectionShell
      title={t('analyticsNav.activity')}
      description={t('analyticsNav.activityDescription')}
      loading={initialLoading}
      schemaMissing={schemaMissing}
      forbidden={forbidden}
      error={activityQuery.isError && !schemaMissing && !forbidden}
      onRetry={() => void activityQuery.refetch()}
    >
      <Card className="min-w-0">
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-sm">{t('monitoring.activityTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          {activityQuery.isFetching && !initialLoading ? (
            <p className="mb-3 text-xs text-muted">{t('monitoring.loading')}</p>
          ) : null}

          {showEmpty ? (
            <p className="py-6 text-center text-sm text-muted">
              {t('monitoring.activityEmpty')}
            </p>
          ) : null}

          {!showEmpty && items.length > 0 ? (
            <>
              <Table className="min-w-[48rem] sm:min-w-[56rem]">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('monitoring.time')}</TableHead>
                    <TableHead>{t('monitoring.method')}</TableHead>
                    <TableHead>{t('monitoring.path')}</TableHead>
                    <TableHead>{t('monitoring.status')}</TableHead>
                    <TableHead>{t('monitoring.category')}</TableHead>
                    <TableHead>{t('monitoring.latency')}</TableHead>
                    <TableHead>{t('monitoring.key')}</TableHead>
                    <TableHead>{t('monitoring.upstream')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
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
                      <TableCell>
                        <span className="ltr-isolate break-all">
                          {formatActivityApiKeyLabel(item.apiKey)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="ltr-isolate break-all">
                          {formatActivityUpstreamLabel(item)}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              <div className="mt-4 flex items-center justify-between gap-3">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1 || activityQuery.isFetching}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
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
                    activityQuery.isFetching ||
                    !activityQuery.data ||
                    page * activityQuery.data.pageSize >=
                      activityQuery.data.total
                  }
                  onClick={() => setPage((current) => current + 1)}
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

export default function ActivityCenterPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <AnalyticsWorkspaceProvider>
        <ActivityCenterContent />
      </AnalyticsWorkspaceProvider>
    </Suspense>
  );
}
