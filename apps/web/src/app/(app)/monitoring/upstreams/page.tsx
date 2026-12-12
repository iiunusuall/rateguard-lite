'use client';

import { Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AnalyticsSectionShell,
  AnalyticsWorkspaceProvider,
  useAnalyticsSectionContext,
} from '@/features/analytics/analytics-section-shell';
import { fetchTopUpstreams } from '@/features/analytics/api';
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

function UpstreamsContent() {
  const { t, formatNumber } = useI18n();
  const { orgId, projectId, range, analyticsAllowed, contextReady } =
    useAnalyticsSectionContext();

  const upstreamsQuery = useQuery({
    queryKey: ['analytics', 'top-upstreams', orgId, projectId, range],
    queryFn: () => fetchTopUpstreams(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
  });

  const schemaMissing =
    upstreamsQuery.error instanceof ApiError &&
    upstreamsQuery.error.status === 503;
  const forbidden =
    upstreamsQuery.error instanceof ApiError &&
    upstreamsQuery.error.status === 403;

  return (
    <AnalyticsSectionShell
      title={t('analyticsNav.upstreams')}
      description={t('analyticsNav.upstreamsDescription')}
      helpArticleId="feat-upstreams"
      loading={upstreamsQuery.isLoading}
      schemaMissing={schemaMissing}
      forbidden={forbidden}
      error={upstreamsQuery.isError && !schemaMissing && !forbidden}
      onRetry={() => void upstreamsQuery.refetch()}
    >
      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-sm">
            {t('monitoring.topUpstreamsTitle')}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          {(upstreamsQuery.data?.items.length ?? 0) === 0 ? (
            <p className="py-6 text-center text-sm text-muted">
              {t('monitoring.chartEmpty')}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('monitoring.upstream')}</TableHead>
                  <TableHead>{t('monitoring.requests')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {upstreamsQuery.data?.items.map((item) => (
                  <TableRow key={item.upstreamId ?? item.name}>
                    <TableCell>
                      <div className="min-w-0">
                        <p className="font-medium text-foreground">{item.name}</p>
                        {item.slug ? (
                          <p className="font-mono text-xs text-muted ltr-isolate">
                            {item.slug}
                          </p>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {formatNumber(item.requests)}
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

export default function UpstreamsAnalyticsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <AnalyticsWorkspaceProvider>
        <UpstreamsContent />
      </AnalyticsWorkspaceProvider>
    </Suspense>
  );
}
