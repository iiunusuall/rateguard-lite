'use client';

import { Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AnalyticsSectionShell,
  AnalyticsWorkspaceProvider,
  useAnalyticsSectionContext,
} from '@/features/analytics/analytics-section-shell';
import { fetchTopKeys } from '@/features/analytics/api';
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

function ApiKeysContent() {
  const { t, formatNumber } = useI18n();
  const { orgId, projectId, range, analyticsAllowed, contextReady } =
    useAnalyticsSectionContext();

  const keysQuery = useQuery({
    queryKey: ['analytics', 'top-keys', orgId, projectId, range],
    queryFn: () => fetchTopKeys(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
  });

  const schemaMissing =
    keysQuery.error instanceof ApiError && keysQuery.error.status === 503;
  const forbidden =
    keysQuery.error instanceof ApiError && keysQuery.error.status === 403;

  return (
    <AnalyticsSectionShell
      title={t('analyticsNav.apiKeys')}
      description={t('analyticsNav.apiKeysDescription')}
      helpArticleId="feat-api-keys"
      loading={keysQuery.isLoading}
      schemaMissing={schemaMissing}
      forbidden={forbidden}
      error={keysQuery.isError && !schemaMissing && !forbidden}
      onRetry={() => void keysQuery.refetch()}
    >
      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-sm">{t('monitoring.topKeysTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          {(keysQuery.data?.items.length ?? 0) === 0 ? (
            <p className="py-6 text-center text-sm text-muted">
              {t('monitoring.chartEmpty')}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('monitoring.key')}</TableHead>
                  <TableHead>{t('monitoring.requests')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {keysQuery.data?.items.map((item) => (
                  <TableRow key={item.apiKeyId ?? item.name}>
                    <TableCell>
                      <div className="min-w-0">
                        <p className="font-medium text-foreground">{item.name}</p>
                        {item.keyPrefix ? (
                          <p className="font-mono text-xs text-muted ltr-isolate">
                            {item.keyPrefix}…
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

export default function ApiKeysAnalyticsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <AnalyticsWorkspaceProvider>
        <ApiKeysContent />
      </AnalyticsWorkspaceProvider>
    </Suspense>
  );
}
