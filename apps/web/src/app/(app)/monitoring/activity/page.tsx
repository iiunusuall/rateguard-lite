'use client';

import { Suspense, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AnalyticsSectionShell,
  AnalyticsWorkspaceProvider,
  useAnalyticsSectionContext,
} from '@/features/analytics/analytics-section-shell';
import { fetchActivity, type ActivityStatus } from '@/features/analytics/api';
import { ActivityEventList } from '@/features/analytics/activity-event-list';
import { keepActivityPlaceholder } from '@/features/analytics/activity-placeholder';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';

function ActivityCenterContent() {
  const { t, formatNumber, formatDate } = useI18n();
  const { orgId, projectId, range, analyticsAllowed, contextReady } =
    useAnalyticsSectionContext();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<ActivityStatus>();
  const filters = [
    { status: undefined, label: t('monitoring.activityAll') },
    { status: '2xx', label: t('monitoring.activitySuccess') },
    { status: '429', label: t('monitoring.activityRateLimited') },
    { status: '4xx', label: t('monitoring.activityClientErrors') },
    { status: '5xx', label: t('monitoring.activityServerErrors') },
  ] as const;

  useEffect(() => {
    setPage(1);
  }, [orgId, projectId, range]);

  const activityQuery = useQuery({
    queryKey: ['analytics', 'activity', orgId, projectId, range, page, status],
    queryFn: () => fetchActivity(orgId, projectId, range, page, status),
    enabled: contextReady && analyticsAllowed,
    // Keep previous rows only for pagination within the same org/project/range/status
    // (RG-2026-09). Cross-tenant or filter changes must not reuse stale rows.
    placeholderData: (previous, previousQuery) =>
      keepActivityPlaceholder({
        previousData: previous,
        previousQueryKey: previousQuery?.queryKey,
        orgId,
        projectId,
        range,
        status,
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
      helpArticleId="feat-analytics"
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
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label={t('monitoring.activityFilter')} className="flex flex-wrap gap-2">
              {filters.map((filter) => (
                <Button
                  key={filter.status ?? 'all'}
                  type="button"
                  size="sm"
                  variant={status === filter.status ? 'default' : 'secondary'}
                  aria-pressed={status === filter.status}
                  onClick={() => {
                    setPage(1);
                    setStatus(filter.status);
                  }}
                >
                  {filter.label}
                </Button>
              ))}
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={activityQuery.isFetching}
              onClick={() => void activityQuery.refetch()}
            >
              {t('monitoring.activityRefresh')}
            </Button>
          </div>
          <p role="status" className="mb-3 text-xs text-muted">
            {activityQuery.isFetching
              ? t('monitoring.loading')
              : activityQuery.isSuccess
                ? t('monitoring.activityCount', { count: formatNumber(activityQuery.data.total) })
                : null}
          </p>
          {initialLoading ? (
            <Skeleton className="h-48 w-full" aria-hidden="true" />
          ) : null}

          {showEmpty ? (
            <p className="py-6 text-center text-sm text-muted">
              {t(status ? 'monitoring.activityFilteredEmpty' : 'monitoring.activityEmpty')}
            </p>
          ) : null}

          {items.length > 0 ? (
            <ActivityEventList
              items={items}
              t={t}
              formatDate={formatDate}
              formatNumber={formatNumber}
            />
          ) : null}

          {activityQuery.data &&
          (page > 1 || activityQuery.data.total > activityQuery.data.pageSize) ? (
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
                {t('monitoring.page', { page: formatNumber(page) })}
              </p>
              <Button
                size="sm"
                variant="secondary"
                disabled={
                  activityQuery.isFetching ||
                  page * activityQuery.data.pageSize >= activityQuery.data.total
                }
                onClick={() => setPage((current) => current + 1)}
              >
                {t('monitoring.next')}
              </Button>
            </div>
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
