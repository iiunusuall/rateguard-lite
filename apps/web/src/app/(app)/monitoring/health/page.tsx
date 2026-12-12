'use client';

import { Database, HeartPulse, RefreshCw, Server, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { BackupGuidance } from '@/features/health/backup-guidance';
import {
  checkBadgeVariant,
  healthCheckIsUp,
  overallBadgeVariant,
  resolvePlatformHealthViewState,
} from '@/features/health/health-status';
import { MigrationDetails } from '@/features/health/migration-details';
import { PlatformHealthStrip } from '@/features/health/platform-health-strip';
import { useOpsStatus } from '@/features/health/use-ops-status';
import { usePlatformHealth } from '@/features/health/use-platform-health';
import { useI18n } from '@/i18n/provider';

export default function HealthCenterPage() {
  const { t, formatDate } = useI18n();
  const healthQuery = usePlatformHealth();
  const opsQuery = useOpsStatus();
  const viewState = resolvePlatformHealthViewState({
    isLoading: healthQuery.isLoading && !healthQuery.data,
    isError: healthQuery.isError,
    status: healthQuery.data?.status,
  });

  const overallLabel =
    viewState === 'operational'
      ? t('healthCenter.operational')
      : viewState === 'degraded'
        ? t('healthCenter.degraded')
        : viewState === 'unavailable'
          ? t('healthCenter.unavailable')
          : t('dashboard.healthUnknown');

  return (
    <div className="rg-page">
      <PageHeader
        title={t('analyticsNav.health')}
        description={t('analyticsNav.healthDescription')}
        helpArticleId="feat-health"
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void healthQuery.refetch();
              void opsQuery.refetch();
            }}
            disabled={healthQuery.isFetching || opsQuery.isFetching}
            aria-label={t('dashboard.retry')}
          >
            <RefreshCw
              className={
                healthQuery.isFetching || opsQuery.isFetching
                  ? 'h-4 w-4 animate-spin motion-reduce:animate-none'
                  : 'h-4 w-4'
              }
              aria-hidden
            />
            {t('dashboard.retry')}
          </Button>
        }
      />

      <ol className="space-y-6">
        <li className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            1 · {t('healthCenter.overallTitle')}
          </p>
          <PlatformHealthStrip showTimestamp />
          {viewState === 'loading' ? (
            <div className="grid gap-3 md:grid-cols-3" aria-hidden>
              {Array.from({ length: 3 }).map((_, index) => (
                <Skeleton key={index} className="h-36 w-full" />
              ))}
            </div>
          ) : null}
          {viewState === 'unavailable' ? (
            <Card className="border-danger/40 bg-danger/5">
              <CardHeader className="p-4 pb-2">
                <CardTitle className="text-sm text-danger">
                  {t('healthCenter.unavailableTitle')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 p-4 pt-0">
                <p className="text-sm text-muted">
                  {t('healthCenter.unavailableBody')}
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void healthQuery.refetch()}
                  disabled={healthQuery.isFetching}
                >
                  {t('dashboard.retry')}
                </Button>
              </CardContent>
            </Card>
          ) : null}
          {viewState === 'operational' || viewState === 'degraded' ? (
            <div className="grid gap-3 md:grid-cols-3">
              <Card
                className={
                  viewState === 'degraded'
                    ? 'border-warning/40 bg-warning/5'
                    : undefined
                }
              >
                <CardHeader className="p-4 pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <HeartPulse className="h-4 w-4 text-primary" aria-hidden />
                    {t('healthCenter.overallTitle')}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 p-4 pt-0">
                  <Badge
                    variant={
                      healthQuery.data
                        ? overallBadgeVariant(healthQuery.data.status)
                        : 'outline'
                    }
                  >
                    {overallLabel}
                  </Badge>
                  <p className="text-sm text-muted">
                    {viewState === 'operational'
                      ? t('healthCenter.overallOkBody')
                      : t('healthCenter.overallDegradedBody')}
                  </p>
                  {healthQuery.data ? (
                    <p className="text-xs text-muted ltr-isolate">
                      {t('healthCenter.lastChecked')}:{' '}
                      {formatDate(healthQuery.data.timestamp)}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="p-4 pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Database className="h-4 w-4 text-primary" aria-hidden />
                    {t('dashboard.healthPostgres')}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 p-4 pt-0">
                  <Badge
                    variant={
                      healthQuery.data
                        ? checkBadgeVariant(healthQuery.data.checks.postgres)
                        : 'outline'
                    }
                  >
                    {healthQuery.data &&
                    healthCheckIsUp(healthQuery.data.checks.postgres)
                      ? t('dashboard.healthUp')
                      : t('dashboard.healthDown')}
                  </Badge>
                  <p className="text-sm text-muted">
                    {t('healthCenter.postgresBody')}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="p-4 pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Server className="h-4 w-4 text-primary" aria-hidden />
                    {t('dashboard.healthRedis')}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 p-4 pt-0">
                  <Badge
                    variant={
                      healthQuery.data
                        ? checkBadgeVariant(healthQuery.data.checks.redis)
                        : 'outline'
                    }
                  >
                    {healthQuery.data &&
                    healthCheckIsUp(healthQuery.data.checks.redis)
                      ? t('dashboard.healthUp')
                      : t('dashboard.healthDown')}
                  </Badge>
                  <p className="text-sm text-muted">
                    {t('healthCenter.redisBody')}
                  </p>
                </CardContent>
              </Card>
            </div>
          ) : null}
        </li>

        <li className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            2 · {t('healthCenter.installTitle')}
          </p>
          <Card>
            <CardHeader className="p-4 pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <ShieldCheck className="h-4 w-4 text-primary" aria-hidden />
                {t('healthCenter.installTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 p-4 pt-0 text-sm text-muted">
              {opsQuery.isLoading ? <Skeleton className="h-16 w-full" /> : null}
              {opsQuery.isError ? (
                <p>{t('healthCenter.installUnavailable')}</p>
              ) : null}
              {opsQuery.data ? (
                <>
                  <p>
                    {t('healthCenter.checkLatency', {
                      dependency: t('dashboard.healthPostgres'),
                      ms: opsQuery.data.checks.postgres.latencyMs,
                    })}
                  </p>
                  <p>
                    {t('healthCenter.checkLatency', {
                      dependency: t('dashboard.healthRedis'),
                      ms: opsQuery.data.checks.redis.latencyMs,
                    })}
                  </p>
                  <MigrationDetails migrations={opsQuery.data.migrations} t={t} />
                  <p>
                    {opsQuery.data.encryptionKeyConfigured
                      ? t('healthCenter.encryptionConfigured')
                      : t('healthCenter.encryptionMissing')}
                  </p>
                </>
              ) : null}
            </CardContent>
          </Card>
        </li>

        <li className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            3 · {t('healthCenter.backupTitle')}
          </p>
          <BackupGuidance
            title={t('healthCenter.backupTitle')}
            body={t('healthCenter.backupBody')}
            restore={t('healthCenter.backupRestore')}
            encryption={t('healthCenter.backupEncryption')}
            redis={t('healthCenter.backupRedis')}
          />
        </li>
      </ol>
    </div>
  );
}
