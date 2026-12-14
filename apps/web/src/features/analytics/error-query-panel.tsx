'use client';

import { useId, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/i18n/provider';
import { classifyErrorPanel } from './error-panel-state';

type ErrorQueryPanelProps = {
  title: string;
  query: Parameters<typeof classifyErrorPanel>[0] & {
    isFetching: boolean;
    refetch: () => Promise<unknown>;
  };
  children: ReactNode;
};

export function ErrorQueryPanel({
  title,
  query,
  children,
}: ErrorQueryPanelProps) {
  const titleId = useId();
  const { t } = useI18n();
  const state = classifyErrorPanel(query);
  const retry = state === 'error' || state === 'unavailable' || state === 'stale';
  const actionLabel = retry
    ? t('monitoring.errorPanelRetry', { title })
    : t('monitoring.errorPanelRefresh', { title });
  const status = query.isFetching
    ? t('monitoring.errorPanelLoading')
    : state === 'forbidden'
      ? t('monitoring.errorPanelForbidden')
      : state === 'unavailable'
        ? t('monitoring.errorPanelUnavailable')
        : state === 'stale'
          ? t('monitoring.errorPanelStale')
          : state === 'error'
            ? t('monitoring.errorPanelFailed')
            : state === 'loading'
              ? t('monitoring.errorPanelLoading')
              : '';

  return (
    <Card role="region" aria-labelledby={titleId}>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 p-4 pb-2">
        <CardTitle id={titleId} className="text-sm">
          {title}
        </CardTitle>
        {state !== 'forbidden' && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={actionLabel}
            title={actionLabel}
            aria-disabled={query.isFetching || state === 'loading'}
            onClick={() => {
              if (!query.isFetching && state !== 'loading') void query.refetch();
            }}
          >
            {retry
              ? t('dashboard.retry')
              : t('monitoring.errorPanelRefreshShort')}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-2 p-4 pt-0">
        <p role="status" className={status ? 'text-sm text-muted' : 'sr-only'}>
          {status}
        </p>
        {state === 'loading' && <Skeleton aria-hidden className="h-20 w-full" />}
        {(state === 'ready' || state === 'stale') && children}
      </CardContent>
    </Card>
  );
}
