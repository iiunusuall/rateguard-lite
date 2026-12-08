'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Gauge,
  KeyRound,
  RefreshCw,
  Shield,
  ShieldAlert,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { MetricCard } from '@/components/ui/metric-card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useI18n } from '@/i18n/provider';
import { fetchApiKeyUsage } from './api';
import {
  formatDurationSeconds,
  resetCountdownLabel,
  usageProgressPercent,
  windowDisplayNameId,
} from './map-overview';
import {
  classifyKeyUsageError,
  mapApiKeyUsage,
} from './map-key-usage';

type ApiKeyUsageDetailProps = {
  apiKeyId: string;
  displayName?: string;
  orgId?: string;
  projectId?: string;
  backHref: string;
  backLabel: string;
};

function UsageMeter({
  percent,
  label,
}: {
  percent: number | null;
  label: string;
}) {
  if (percent == null) {
    return <span className="text-xs text-muted">{label}</span>;
  }
  return (
    <div className="min-w-[8rem] space-y-1" aria-label={label}>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
        <div
          className={cn(
            'h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none',
            percent >= 95 && 'bg-danger',
            percent >= 80 && percent < 95 && 'bg-warning',
          )}
          style={{ width: `${Math.min(100, percent)}%` }}
        />
      </div>
      <p className="text-[11px] tabular-nums text-muted">{label}</p>
    </div>
  );
}

export function ApiKeyUsageDetail({
  apiKeyId,
  displayName,
  orgId,
  projectId,
  backHref,
  backLabel,
}: ApiKeyUsageDetailProps) {
  const { t, formatNumber, formatDate } = useI18n();

  const usageQuery = useQuery({
    queryKey: ['usage', 'api-key', apiKeyId],
    queryFn: () => fetchApiKeyUsage(apiKeyId),
    enabled: Boolean(apiKeyId),
  });

  const mapped = mapApiKeyUsage(usageQuery.data);
  const errorKind =
    usageQuery.error instanceof ApiError
      ? classifyKeyUsageError(usageQuery.error.status)
      : usageQuery.isError
        ? 'error'
        : null;

  const durationLabels = {
    unavailable: t('quota.unavailable'),
    seconds: (n: number) => t('quota.durationSeconds', { n: formatNumber(n) }),
    minutes: (n: number) => t('quota.durationMinutes', { n: formatNumber(n) }),
    hours: (n: number) => t('quota.durationHours', { n: formatNumber(n) }),
    days: (n: number) => t('quota.durationDays', { n: formatNumber(n) }),
  };

  const resetLabels = {
    unavailable: t('quota.unavailable'),
    now: t('quota.resetNow'),
    inSeconds: (n: number) => t('quota.resetInSeconds', { n: formatNumber(n) }),
    inMinutes: (n: number) => t('quota.resetInMinutes', { n: formatNumber(n) }),
    inHours: (n: number) => t('quota.resetInHours', { n: formatNumber(n) }),
  };

  const policyStudioHref =
    orgId && projectId
      ? `/organizations/${orgId}/projects/${projectId}/policies`
      : null;
  const managementHref =
    orgId && projectId
      ? `/organizations/${orgId}/projects/${projectId}`
      : null;

  if (usageQuery.isLoading) {
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-20 w-full" />
          ))}
        </div>
        <Skeleton className="h-56 w-full" />
      </div>
    );
  }

  if (errorKind === 'forbidden') {
    return (
      <EmptyState
        icon={ShieldAlert}
        title={t('keyUsage.forbiddenTitle')}
        description={t('keyUsage.forbiddenBody')}
        action={
          <Link href={backHref}>
            <Button size="sm" variant="secondary">
              {backLabel}
            </Button>
          </Link>
        }
      />
    );
  }

  if (errorKind === 'not_found') {
    return (
      <EmptyState
        icon={KeyRound}
        title={t('keyUsage.notFoundTitle')}
        description={t('keyUsage.notFoundBody')}
        action={
          <Link href={backHref}>
            <Button size="sm" variant="secondary">
              {backLabel}
            </Button>
          </Link>
        }
      />
    );
  }

  if (errorKind === 'redis_unavailable') {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={backHref}>
            <Button size="sm" variant="ghost" aria-label={backLabel}>
              <ArrowLeft className="h-4 w-4" />
              <span>{backLabel}</span>
            </Button>
          </Link>
        </div>
        <div
          role="status"
          className="rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning"
        >
          <p className="font-medium">{t('keyUsage.redisUnavailableTitle')}</p>
          <p className="mt-1">{t('keyUsage.redisUnavailableBody')}</p>
          <p className="mt-2 text-xs text-warning/90">
            {t('keyUsage.redisUnavailablePolicyNote')}
          </p>
          <Button
            size="sm"
            variant="secondary"
            className="mt-3"
            onClick={() => void usageQuery.refetch()}
          >
            {t('quota.retry')}
          </Button>
        </div>
      </div>
    );
  }

  if (errorKind || !mapped) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title={t('keyUsage.loadFailed')}
        action={
          <Button size="sm" onClick={() => void usageQuery.refetch()}>
            {t('quota.retry')}
          </Button>
        }
      />
    );
  }

  const titleName = displayName?.trim() || mapped.keyPrefixMasked;

  return (
    <div className="space-y-4">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <Link href={backHref}>
            <Button size="sm" variant="ghost" aria-label={backLabel}>
              <ArrowLeft className="h-4 w-4" />
              <span>{backLabel}</span>
            </Button>
          </Link>
          <div>
            <h2 className="truncate text-xl font-semibold text-foreground">
              {titleName}
            </h2>
            <p className="font-mono text-sm text-muted ltr-isolate">
              {mapped.keyPrefixMasked}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={mapped.revoked ? 'secondary' : 'success'}>
              {mapped.revoked
                ? t('quota.keyStatusRevoked')
                : t('quota.keyStatusActive')}
            </Badge>
            <Badge
              variant={mapped.redisAvailable ? 'success' : 'danger'}
            >
              {t('quota.redisLabel')}:{' '}
              {mapped.redisAvailable
                ? t('quota.redisAvailable')
                : t('quota.redisUnavailable')}
            </Badge>
            <Badge
              variant={mapped.advancedSchemaReady ? 'success' : 'warning'}
            >
              {t('quota.advancedLabel')}:{' '}
              {mapped.advancedSchemaReady
                ? t('quota.advancedReady')
                : t('quota.advancedUnavailable')}
            </Badge>
          </div>
          <p className="text-xs text-muted">
            {mapped.lastUsedAt
              ? t('keyUsage.lastUsed', {
                  time: formatDate(mapped.lastUsedAt),
                })
              : t('keyUsage.lastUsedNever')}
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {policyStudioHref ? (
              <Link
                href={policyStudioHref}
                className="text-xs font-medium text-primary underline-offset-2 hover:underline"
              >
                {t('quota.linkPolicyStudio')}
              </Link>
            ) : null}
            {managementHref ? (
              <>
                {policyStudioHref ? (
                  <span className="text-xs text-muted" aria-hidden>
                    ·
                  </span>
                ) : null}
                <Link
                  href={managementHref}
                  className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                >
                  {t('quota.linkApiKeys')}
                </Link>
              </>
            ) : null}
          </div>
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void usageQuery.refetch()}
          aria-label={t('quota.refresh')}
          disabled={usageQuery.isFetching}
        >
          <RefreshCw
            className={cn(
              'h-4 w-4',
              usageQuery.isFetching &&
                'animate-spin motion-reduce:animate-none',
            )}
          />
          <span className="hidden sm:inline">{t('quota.refresh')}</span>
        </Button>
      </div>

      {mapped.revoked ? (
        <div
          role="status"
          className="rounded-xl border border-border bg-surface-muted px-4 py-3 text-sm text-muted"
        >
          <p className="font-medium text-foreground">
            {t('keyUsage.revokedTitle')}
          </p>
          <p className="mt-1">{t('keyUsage.revokedBody')}</p>
        </div>
      ) : null}

      {!mapped.redisAvailable ? (
        <div
          role="status"
          className="rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning"
        >
          <p className="font-medium">{t('keyUsage.redisUnavailableTitle')}</p>
          <p className="mt-1">{t('keyUsage.redisUnavailableBody')}</p>
        </div>
      ) : null}

      {!mapped.advancedSchemaReady ? (
        <div
          role="status"
          className="rounded-xl border border-border bg-surface-muted px-4 py-3 text-sm text-muted"
        >
          <p className="font-medium text-foreground">
            {t('quota.advancedBannerTitle')}
          </p>
          <p className="mt-1">{t('quota.advancedBannerBody')}</p>
        </div>
      ) : null}

      <section aria-labelledby="key-usage-summary" className="space-y-3">
        <h3
          id="key-usage-summary"
          className="text-sm font-semibold text-foreground"
        >
          {t('keyUsage.liveSummary')}
        </h3>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label={t('keyUsage.shortUsed')}
            value={
              mapped.summaryMetrics[0]?.available &&
              mapped.summaryMetrics[0].used != null
                ? formatNumber(mapped.summaryMetrics[0].used)
                : t('quota.valueUnavailable')
            }
            hint={
              mapped.summaryMetrics[0]?.percent != null
                ? t('quota.usagePercent', {
                    n: formatNumber(mapped.summaryMetrics[0].percent),
                  })
                : t('quota.scopeUnavailable')
            }
            icon={Gauge}
          />
          <MetricCard
            label={t('keyUsage.shortRemaining')}
            value={
              mapped.summaryMetrics[1]?.available &&
              mapped.summaryMetrics[1].remaining != null
                ? formatNumber(mapped.summaryMetrics[1].remaining)
                : t('quota.valueUnavailable')
            }
            hint={
              mapped.shortLimit != null
                ? t('keyUsage.limitHint', {
                    n: formatNumber(mapped.shortLimit),
                  })
                : t('quota.unavailable')
            }
            icon={Gauge}
          />
          <MetricCard
            label={t('keyUsage.longUsed')}
            value={
              mapped.summaryMetrics[2]?.available &&
              mapped.summaryMetrics[2].used != null
                ? formatNumber(mapped.summaryMetrics[2].used)
                : t('quota.valueUnavailable')
            }
            hint={
              mapped.summaryMetrics[2]?.percent != null
                ? t('quota.usagePercent', {
                    n: formatNumber(mapped.summaryMetrics[2].percent),
                  })
                : t('quota.scopeUnavailable')
            }
            icon={Gauge}
          />
          <MetricCard
            label={t('keyUsage.longRemaining')}
            value={
              mapped.summaryMetrics[3]?.available &&
              mapped.summaryMetrics[3].remaining != null
                ? formatNumber(mapped.summaryMetrics[3].remaining)
                : t('quota.valueUnavailable')
            }
            hint={
              mapped.longLimit != null
                ? t('keyUsage.limitHint', {
                    n: formatNumber(mapped.longLimit),
                  })
                : t('quota.unavailable')
            }
            icon={Gauge}
          />
          {mapped.hasQuotaConfig ? (
            <>
              <MetricCard
                label={t('keyUsage.quotaUsed')}
                value={
                  mapped.summaryMetrics.find((m) => m.id === 'quotaUsed')
                    ?.available &&
                  mapped.summaryMetrics.find((m) => m.id === 'quotaUsed')
                    ?.used != null
                    ? formatNumber(
                        mapped.summaryMetrics.find((m) => m.id === 'quotaUsed')!
                          .used!,
                      )
                    : t('quota.valueUnavailable')
                }
                hint={
                  mapped.summaryMetrics.find((m) => m.id === 'quotaUsed')
                    ?.percent != null
                    ? t('quota.usagePercent', {
                        n: formatNumber(
                          mapped.summaryMetrics.find(
                            (m) => m.id === 'quotaUsed',
                          )!.percent!,
                        ),
                      })
                    : t('quota.scopeUnavailable')
                }
                icon={Gauge}
                tone="neutral"
              />
              <MetricCard
                label={t('keyUsage.quotaRemaining')}
                value={
                  mapped.summaryMetrics.find((m) => m.id === 'quotaRemaining')
                    ?.available &&
                  mapped.summaryMetrics.find((m) => m.id === 'quotaRemaining')
                    ?.remaining != null
                    ? formatNumber(
                        mapped.summaryMetrics.find(
                          (m) => m.id === 'quotaRemaining',
                        )!.remaining!,
                      )
                    : t('quota.valueUnavailable')
                }
                hint={
                  mapped.quotaLimit != null
                    ? t('keyUsage.limitHint', {
                        n: formatNumber(mapped.quotaLimit),
                      })
                    : t('quota.emptyNoQuota')
                }
                icon={Gauge}
              />
            </>
          ) : (
            <MetricCard
              label={t('keyUsage.quotaUsed')}
              value={t('quota.emptyNoQuota')}
              hint={t('keyUsage.quotaNotConfigured')}
              icon={Gauge}
            />
          )}
        </div>
      </section>

      <section aria-labelledby="key-usage-policy" className="space-y-3">
        <h3
          id="key-usage-policy"
          className="text-sm font-semibold text-foreground"
        >
          {t('keyUsage.policyTitle')}
        </h3>
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm">
              {t('keyUsage.policyConfigured')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 p-4 pt-0 text-sm">
            {!mapped.hasPolicyId && mapped.policySourceKey === 'quota.policySourceNone' ? (
              <p className="text-muted">{t('keyUsage.noPolicy')}</p>
            ) : (
              <dl className="grid gap-3 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted">{t('keyUsage.policySource')}</dt>
                  <dd>
                    {t(mapped.policySourceKey as Parameters<typeof t>[0])}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">{t('keyUsage.policyId')}</dt>
                  <dd className="font-mono text-xs ltr-isolate">
                    {mapped.policyId ?? t('quota.valueUnavailable')}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">{t('keyUsage.shortConfig')}</dt>
                  <dd className="tabular-nums">
                    {mapped.shortLimit != null
                      ? `${formatNumber(mapped.shortLimit)} / ${formatDurationSeconds(mapped.shortWindowSeconds, durationLabels)}`
                      : t('quota.unavailable')}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">{t('keyUsage.longConfig')}</dt>
                  <dd className="tabular-nums">
                    {mapped.longLimit != null
                      ? `${formatNumber(mapped.longLimit)} / ${formatDurationSeconds(mapped.longWindowSeconds, durationLabels)}`
                      : t('quota.unavailable')}
                  </dd>
                </div>
                {mapped.advancedSchemaReady ? (
                  <>
                    <div>
                      <dt className="text-xs text-muted">
                        {t('keyUsage.burstConfig')}
                      </dt>
                      <dd className="tabular-nums">
                        {mapped.hasBurstConfig
                          ? `${formatNumber(mapped.burstLimit!)} / ${formatDurationSeconds(mapped.burstWindowSeconds, durationLabels)}`
                          : t('quota.unavailable')}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted">
                        {t('keyUsage.quotaConfig')}
                      </dt>
                      <dd className="tabular-nums">
                        {mapped.hasQuotaConfig
                          ? `${formatNumber(mapped.quotaLimit!)} / ${formatDurationSeconds(mapped.quotaPeriodSeconds, durationLabels)}`
                          : t('quota.emptyNoQuota')}
                      </dd>
                    </div>
                  </>
                ) : null}
              </dl>
            )}
            <p className="text-xs text-muted">{t('keyUsage.policyVsLive')}</p>
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="key-usage-windows" className="space-y-3">
        <h3
          id="key-usage-windows"
          className="text-sm font-semibold text-foreground"
        >
          {t('keyUsage.windowsTitle')}
        </h3>
        {!mapped.redisAvailable ? (
          <EmptyState
            icon={ShieldAlert}
            title={t('keyUsage.windowsUnavailableTitle')}
            description={t('keyUsage.windowsUnavailableBody')}
          />
        ) : mapped.windows.length === 0 ? (
          <EmptyState
            icon={Shield}
            title={t('keyUsage.windowsEmptyTitle')}
            description={t('keyUsage.windowsEmptyBody')}
          />
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {mapped.windows.map((window) => {
              const percent = usageProgressPercent(window.used, window.limit);
              const nameKey = windowDisplayNameId(window.id) as
                | 'quota.windowShort'
                | 'quota.windowLong'
                | 'quota.windowBurst'
                | 'quota.windowQuota'
                | 'quota.windowExtra'
                | 'quota.windowOther';
              return (
                <li
                  key={`${window.id}-${window.windowSeconds}-${window.resetSeconds}`}
                  className="rg-surface space-y-3 p-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        {t(nameKey)}
                        {window.id.startsWith('extra') ||
                        window.id.startsWith('rule') ? (
                          <span className="ms-1 font-mono text-xs text-muted">
                            ({window.id})
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-1 text-xs text-muted">
                        {t('quota.windowDuration')}:{' '}
                        {formatDurationSeconds(
                          window.windowSeconds,
                          durationLabels,
                        )}
                      </p>
                    </div>
                    <UsageMeter
                      percent={percent}
                      label={
                        percent == null
                          ? t('quota.unavailable')
                          : t('quota.usagePercent', {
                              n: formatNumber(percent),
                            })
                      }
                    />
                  </div>
                  <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                    <div>
                      <dt className="text-muted">{t('quota.windowLimit')}</dt>
                      <dd className="tabular-nums text-foreground">
                        {formatNumber(window.limit)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">{t('quota.windowUsed')}</dt>
                      <dd className="tabular-nums text-foreground">
                        {formatNumber(window.used)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">
                        {t('quota.windowRemaining')}
                      </dt>
                      <dd className="tabular-nums text-foreground">
                        {formatNumber(window.remaining)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">{t('quota.windowReset')}</dt>
                      <dd className="text-foreground">
                        {resetCountdownLabel(
                          window.resetSeconds,
                          resetLabels,
                        )}
                      </dd>
                    </div>
                  </dl>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
