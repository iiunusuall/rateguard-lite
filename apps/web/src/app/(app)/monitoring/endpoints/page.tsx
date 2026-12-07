'use client';

import { Suspense, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AnalyticsSectionShell,
  AnalyticsWorkspaceProvider,
  useAnalyticsSectionContext,
} from '@/features/analytics/analytics-section-shell';
import { fetchActivity, fetchStatusCodes } from '@/features/analytics/api';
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
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';

function EndpointsContent() {
  const { t, formatNumber, formatDate } = useI18n();
  const { orgId, projectId, range, analyticsAllowed, contextReady } =
    useAnalyticsSectionContext();

  const statusQuery = useQuery({
    queryKey: ['analytics', 'status', orgId, projectId, range],
    queryFn: () => fetchStatusCodes(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
  });
  const activityQuery = useQuery({
    queryKey: ['analytics', 'activity', orgId, projectId, range, 1],
    queryFn: () => fetchActivity(orgId, projectId, range, 1),
    enabled: contextReady && analyticsAllowed,
  });

  const pathRollup = useMemo(() => {
    const map = new Map<string, { method: string; path: string; count: number }>();
    for (const item of activityQuery.data?.items ?? []) {
      const key = `${item.method} ${item.path}`;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { method: item.method, path: item.path, count: 1 });
      }
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [activityQuery.data?.items]);

  const schemaMissing =
    statusQuery.error instanceof ApiError && statusQuery.error.status === 503;
  const forbidden =
    statusQuery.error instanceof ApiError && statusQuery.error.status === 403;

  return (
    <AnalyticsSectionShell
      title={t('analyticsNav.endpoints')}
      description={t('analyticsNav.endpointsDescription')}
      loading={statusQuery.isLoading || activityQuery.isLoading}
      schemaMissing={schemaMissing}
      forbidden={forbidden}
      error={statusQuery.isError && !schemaMissing && !forbidden}
      onRetry={() => void statusQuery.refetch()}
    >
      <div className="rounded-xl border border-border bg-surface-muted px-4 py-3 text-sm text-muted">
        {t('analyticsNav.endpointsLimitation')}
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Card>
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

        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm">
              {t('analyticsNav.recentPathsTitle')}
            </CardTitle>
            <CardDescription>
              {t('analyticsNav.recentPathsBody')}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            {pathRollup.length === 0 ? (
              <p className="text-sm text-muted">{t('monitoring.chartEmpty')}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('monitoring.method')}</TableHead>
                    <TableHead>{t('monitoring.path')}</TableHead>
                    <TableHead>{t('monitoring.requests')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pathRollup.map((row) => (
                    <TableRow key={`${row.method}-${row.path}`}>
                      <TableCell>
                        <span className="ltr-isolate font-medium">
                          {row.method}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="ltr-isolate break-all">{row.path}</span>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {formatNumber(row.count)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-sm">{t('monitoring.activityTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          {(activityQuery.data?.items.length ?? 0) === 0 ? (
            <p className="py-6 text-center text-sm text-muted">
              {t('monitoring.activityEmpty')}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('monitoring.time')}</TableHead>
                  <TableHead>{t('monitoring.method')}</TableHead>
                  <TableHead>{t('monitoring.path')}</TableHead>
                  <TableHead>{t('monitoring.status')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {activityQuery.data?.items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="whitespace-nowrap">
                      {formatDate(item.createdAt)}
                    </TableCell>
                    <TableCell>
                      <span className="ltr-isolate">{item.method}</span>
                    </TableCell>
                    <TableCell>
                      <span className="ltr-isolate break-all">{item.path}</span>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          item.statusCode >= 400 ? 'warning' : 'success'
                        }
                      >
                        {item.statusCode}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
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
