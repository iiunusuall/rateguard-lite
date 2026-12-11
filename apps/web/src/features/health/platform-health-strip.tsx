'use client';

import { Database, Server } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  checkBadgeVariant,
  overallBadgeVariant,
} from '@/features/health/health-status';
import { usePlatformHealth } from '@/features/health/use-platform-health';
import { useI18n } from '@/i18n/provider';
import { cn } from '@/lib/utils';

type PlatformHealthStripProps = {
  className?: string;
  showTimestamp?: boolean;
};

export function PlatformHealthStrip({
  className,
  showTimestamp = false,
}: PlatformHealthStripProps) {
  const { t, formatDate } = useI18n();
  const healthQuery = usePlatformHealth();

  return (
    <div
      className={cn('rg-health-strip', className)}
      aria-label={t('dashboard.healthTitle')}
    >
      <span className="text-xs font-medium text-muted">
        {t('dashboard.healthTitle')}
      </span>
      {healthQuery.isLoading && !healthQuery.data ? (
        <Skeleton className="h-5 w-40" />
      ) : null}
      {healthQuery.isError && !healthQuery.data ? (
        <>
          <span className="text-xs text-danger">
            {t('dashboard.loadHealthFailed')}
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={() => void healthQuery.refetch()}
          >
            {t('dashboard.retry')}
          </Button>
        </>
      ) : null}
      {healthQuery.data ? (
        <>
          <Badge variant={overallBadgeVariant(healthQuery.data.status)}>
            {healthQuery.data.status === 'ok'
              ? t('dashboard.healthOk')
              : t('dashboard.healthDegraded')}
          </Badge>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted">
            <Database className="h-3.5 w-3.5" aria-hidden />
            {t('dashboard.healthPostgres')}
            <Badge
              variant={checkBadgeVariant(healthQuery.data.checks.postgres)}
            >
              {healthQuery.data.checks.postgres === 'up'
                ? t('dashboard.healthUp')
                : t('dashboard.healthDown')}
            </Badge>
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted">
            <Server className="h-3.5 w-3.5" aria-hidden />
            {t('dashboard.healthRedis')}
            <Badge variant={checkBadgeVariant(healthQuery.data.checks.redis)}>
              {healthQuery.data.checks.redis === 'up'
                ? t('dashboard.healthUp')
                : t('dashboard.healthDown')}
            </Badge>
          </span>
          {showTimestamp ? (
            <span className="text-xs text-muted ltr-isolate">
              {t('healthCenter.lastChecked')}:{' '}
              {formatDate(healthQuery.data.timestamp)}
            </span>
          ) : null}
          {healthQuery.isError ? (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={() => void healthQuery.refetch()}
              disabled={healthQuery.isFetching}
            >
              {t('dashboard.retry')}
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
