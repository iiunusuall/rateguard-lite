'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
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
import { cn } from '@/lib/utils';
import { useI18n } from '@/i18n/provider';
import type { AnalyticsRangePreset } from '@/features/analytics/api';
import {
  fetchProjectUsageOverview,
  USAGE_DEFAULT_PAGE_SIZE,
} from './api';
import { apiKeyUsageHref } from './map-key-usage';
import {
  buildOverviewMetrics,
  classifyEmptyOverview,
  itemHasQuota,
  maskApiKeyPrefix,
  policySourceLabelKey,
  resetCountdownLabel,
  usageProgressPercent,
  usageStateTone,
} from './map-overview';
import { QuotaAnalyticsPanels } from './quota-analytics-panels';
import type { UsageWindowState } from './types';

type QuotaCenterProps = {
  orgId: string;
  projectId: string;
  range: AnalyticsRangePreset;
  orgName?: string;
  projectName?: string;
  enabled: boolean;
};

function UsageBar({
  percent,
  tone,
  label,
}: {
  percent: number | null;
  tone: 'neutral' | 'success' | 'warning' | 'danger';
  label: string;
}) {
  if (percent == null) {
    return <span className="text-xs text-muted">{label}</span>;
  }
  const fill =
    tone === 'danger'
      ? 'bg-danger'
      : tone === 'warning'
        ? 'bg-warning'
        : 'bg-primary';
  return (
    <div className="min-w-[7rem] space-y-1" aria-label={label}>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
        <div
          className={cn(
            'h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none',
            fill,
          )}
          style={{ width: `${Math.min(100, percent)}%` }}
        />
      </div>
      <p className="text-[11px] tabular-nums text-muted">{label}</p>
    </div>
  );
}

function stateBadgeVariant(
  state: UsageWindowState,
): 'success' | 'warning' | 'danger' | 'secondary' {
  switch (state) {
    case 'approaching':
      return 'warning';
    case 'critical':
    case 'exceeded':
      return 'danger';
    case 'normal':
      return 'success';
    default:
      return 'secondary';
  }
}

export function QuotaCenter({
  orgId,
  projectId,
  range,
  orgName,
  projectName,
  enabled,
}: QuotaCenterProps) {
  const { t, formatNumber, formatDate } = useI18n();
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [orgId, projectId]);

  const overviewQuery = useQuery({
    queryKey: ['usage', 'overview', orgId, projectId, page],
    queryFn: () =>
      fetchProjectUsageOverview(orgId, projectId, page, USAGE_DEFAULT_PAGE_SIZE),
    enabled: enabled && Boolean(orgId) && Boolean(projectId),
  });

  const overview = overviewQuery.data;
  const metrics = useMemo(
    () => buildOverviewMetrics(overview),
    [overview],
  );
  const emptyKind = classifyEmptyOverview(overview);

  const resetLabels = {
    unavailable: t('quota.unavailable'),
    now: t('quota.resetNow'),
    inSeconds: (n: number) => t('quota.resetInSeconds', { n: formatNumber(n) }),
    inMinutes: (n: number) => t('quota.resetInMinutes', { n: formatNumber(n) }),
    inHours: (n: number) => t('quota.resetInHours', { n: formatNumber(n) }),
  };

  const stateLabel = (state: UsageWindowState) => {
    switch (state) {
      case 'approaching':
        return t('quota.stateApproaching');
      case 'critical':
        return t('quota.stateCritical');
      case 'exceeded':
        return t('quota.stateExceeded');
      default:
        return t('quota.stateNormal');
    }
  };

  const metricLabel = (kind: (typeof metrics)[number]['kind']) => {
    switch (kind) {
      case 'eligibleKeys':
        return t('quota.metricEligible');
      case 'activeKeys':
        return t('quota.metricActive');
      case 'keysWithPolicy':
        return t('quota.metricWithPolicy');
      case 'approaching':
        return t('quota.metricApproaching');
      case 'atOrAbove':
        return t('quota.metricAtOrAbove');
      case 'configuredQuota':
        return t('quota.metricConfiguredQuota');
    }
  };

  const scopeHint = (scope: (typeof metrics)[number]['scope']) => {
    if (scope === 'project') return t('quota.scopeProject');
    if (scope === 'page') return t('quota.scopePage');
    return t('quota.scopeUnavailable');
  };

  const forbidden =
    overviewQuery.error instanceof ApiError && overviewQuery.error.status === 403;
  const loadError =
    overviewQuery.isError && !forbidden;

  const totalPages =
    overview && overview.pageSize > 0
      ? Math.max(1, Math.ceil(overview.totalKeys / overview.pageSize))
      : 1;

  const lastUpdated =
    overviewQuery.dataUpdatedAt > 0
      ? t('quota.lastUpdated', {
          time: formatDate(overviewQuery.dataUpdatedAt),
        })
      : t('quota.lastUpdatedUnknown');

  if (overviewQuery.isLoading) {
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-16 w-full" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-20 w-full" />
          ))}
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (forbidden) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title={t('dashboard.permissionTitle')}
        description={t('dashboard.permissionBody')}
      />
    );
  }

  const liveFailed = loadError || !overview;

  return (
    <div className="space-y-4">
      <div
        className="rounded-[var(--radius-sm)] border border-border bg-surface-muted px-3 py-2 text-xs text-muted"
        role="note"
      >
        <p className="font-medium text-foreground">
          {t('quotaAnalytics.rejectionNoteLabel')}
        </p>
        <p className="mt-0.5">{t('quotaAnalytics.rejectionNoteHint')}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-xs text-muted">
            {t('quota.contextLine', {
              org: orgName || orgId,
              project: projectName || projectId,
            })}
          </p>
          <p className="text-xs text-muted">{lastUpdated}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Link
              href={`/organizations/${orgId}/projects/${projectId}/policies`}
              className="text-xs font-medium text-primary underline-offset-2 hover:underline"
            >
              {t('quota.linkPolicyStudio')}
            </Link>
            <span className="text-xs text-muted" aria-hidden>
              ·
            </span>
            <Link
              href={`/organizations/${orgId}/projects/${projectId}`}
              className="text-xs font-medium text-primary underline-offset-2 hover:underline"
            >
              {t('quota.linkApiKeys')}
            </Link>
          </div>
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void overviewQuery.refetch()}
          aria-label={t('quota.refresh')}
          disabled={overviewQuery.isFetching}
        >
          <RefreshCw
            className={cn(
              'h-4 w-4',
              overviewQuery.isFetching && 'animate-spin motion-reduce:animate-none',
            )}
          />
          <span className="hidden sm:inline">{t('quota.refresh')}</span>
        </Button>
      </div>

      {liveFailed ? (
        <EmptyState
          icon={ShieldAlert}
          title={t('monitoring.loadFailed')}
          action={
            <Button size="sm" onClick={() => void overviewQuery.refetch()}>
              {t('quota.retry')}
            </Button>
          }
        />
      ) : null}

      {overview ? (
        <>
          <section
            aria-labelledby="quota-system-status"
            className="rg-surface space-y-3 p-3.5"
          >
            <h2
              id="quota-system-status"
              className="text-sm font-semibold text-foreground"
            >
              {t('quota.systemStatus')}
            </h2>
            <div className="flex flex-wrap gap-2">
              <Badge
                variant={overview.redisAvailable ? 'success' : 'danger'}
                className="gap-1.5"
              >
                <span className="sr-only">{t('quota.redisLabel')}: </span>
                {t('quota.redisLabel')}:{' '}
                {overview.redisAvailable
                  ? t('quota.redisAvailable')
                  : t('quota.redisUnavailable')}
              </Badge>
              <Badge
                variant={overview.advancedSchemaReady ? 'success' : 'warning'}
                className="gap-1.5"
              >
                <span className="sr-only">{t('quota.advancedLabel')}: </span>
                {t('quota.advancedLabel')}:{' '}
                {overview.advancedSchemaReady
                  ? t('quota.advancedReady')
                  : t('quota.advancedUnavailable')}
              </Badge>
            </div>
          </section>

          {!overview.redisAvailable ? (
            <div
              role="status"
              className="rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning"
            >
              <p className="font-medium">{t('quota.redisBannerTitle')}</p>
              <p className="mt-1 text-warning/90">{t('quota.redisBannerBody')}</p>
              <Button
                size="sm"
                variant="secondary"
                className="mt-3"
                onClick={() => void overviewQuery.refetch()}
              >
                {t('quota.retry')}
              </Button>
            </div>
          ) : null}

          {overview.redisAvailable && !overview.advancedSchemaReady ? (
            <div
              role="status"
              className="rounded-xl border border-border bg-surface-muted px-4 py-3 text-sm text-muted"
            >
              <p className="font-medium text-foreground">
                {t('quota.advancedBannerTitle')}
              </p>
              <p className="mt-1">{t('quota.advancedBannerBody')}</p>
              <Link
                href={`/organizations/${orgId}/projects/${projectId}/policies`}
                className="mt-2 inline-block text-xs font-medium text-primary underline-offset-2 hover:underline"
              >
                {t('quota.linkPolicyStudio')}
              </Link>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {metrics.map((metric) => {
              const tone =
                metric.kind === 'atOrAbove' && (metric.value ?? 0) > 0
                  ? 'danger'
                  : metric.kind === 'approaching' && (metric.value ?? 0) > 0
                    ? 'warning'
                    : 'neutral';
              const Icon =
                metric.kind === 'eligibleKeys' || metric.kind === 'activeKeys'
                  ? KeyRound
                  : metric.kind === 'keysWithPolicy'
                    ? Shield
                    : metric.kind === 'configuredQuota'
                      ? Gauge
                      : AlertTriangle;
              return (
                <MetricCard
                  key={metric.kind}
                  label={metricLabel(metric.kind)}
                  value={
                    metric.value == null
                      ? t('quota.valueUnavailable')
                      : formatNumber(metric.value)
                  }
                  hint={scopeHint(metric.scope)}
                  icon={Icon}
                  tone={tone}
                />
              );
            })}
          </div>
        </>
      ) : null}

      <QuotaAnalyticsPanels
        orgId={orgId}
        projectId={projectId}
        range={range}
        enabled={enabled}
        overview={overview}
        overviewLoading={overviewQuery.isLoading}
      />

      {overview && emptyKind === 'no_keys' ? (
        <EmptyState
          icon={KeyRound}
          title={t('quota.emptyNoKeysTitle')}
          description={t('quota.emptyNoKeysBody')}
          action={
            <Link href={`/organizations/${orgId}/projects/${projectId}`}>
              <Button size="sm">{t('quota.linkApiKeys')}</Button>
            </Link>
          }
        />
      ) : null}

      {overview && emptyKind === 'no_live_rows' ? (
        <EmptyState
          icon={Gauge}
          title={t('quota.emptyNoLiveTitle')}
          description={t('quota.emptyNoLiveBody')}
        />
      ) : null}

      {overview && emptyKind === 'ready' ? (
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm">{t('quota.tableTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="p-0 pt-0">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('quota.colKey')}</TableHead>
                    <TableHead>{t('quota.colPolicy')}</TableHead>
                    <TableHead>{t('quota.colQuotaLimit')}</TableHead>
                    <TableHead>{t('quota.colUsed')}</TableHead>
                    <TableHead>{t('quota.colRemaining')}</TableHead>
                    <TableHead>{t('quota.colUsage')}</TableHead>
                    <TableHead>{t('quota.colReset')}</TableHead>
                    <TableHead>{t('quota.colStatus')}</TableHead>
                    <TableHead className="text-end">
                      {t('quota.colAction')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {overview.items.map((item) => {
                    const revoked = item.status !== 'ACTIVE';
                    const hasQuota = itemHasQuota(item);
                    const displayPercent = hasQuota
                      ? usageProgressPercent(item.quotaUsed, item.quotaLimit)
                      : item.tightestUtilizationPercent;
                    const tone = usageStateTone(item.state);
                    const quotaWindow = item.windows.find((w) => w.id === 'quota');
                    const resetSource =
                      quotaWindow?.resetSeconds ??
                      item.windows[0]?.resetSeconds ??
                      null;

                    return (
                      <TableRow key={item.apiKeyId}>
                        <TableCell>
                          <div className="min-w-0">
                            <Link
                              href={apiKeyUsageHref(item.apiKeyId, {
                                from: 'quota',
                                orgId,
                                projectId,
                                name: item.name,
                              })}
                              className="font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]"
                            >
                              {item.name}
                            </Link>
                            <p className="font-mono text-xs text-muted ltr-isolate">
                              {maskApiKeyPrefix(item.keyPrefix)}
                            </p>
                            <Badge variant="outline" className="mt-1">
                              {revoked
                                ? t('quota.keyStatusRevoked')
                                : t('quota.keyStatusActive')}
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell className="text-sm">
                          {t(
                            policySourceLabelKey(
                              item.policySource,
                            ) as Parameters<typeof t>[0],
                          )}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {hasQuota && item.quotaLimit != null
                            ? formatNumber(item.quotaLimit)
                            : t('quota.emptyNoQuota')}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {revoked
                            ? t('quota.emptyRevoked')
                            : hasQuota && item.quotaUsed != null
                              ? formatNumber(item.quotaUsed)
                              : t('quota.valueUnavailable')}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {revoked
                            ? t('quota.valueUnavailable')
                            : hasQuota && item.quotaRemaining != null
                              ? formatNumber(item.quotaRemaining)
                              : t('quota.valueUnavailable')}
                        </TableCell>
                        <TableCell>
                          {revoked ? (
                            <span className="text-xs text-muted">
                              {t('quota.emptyRevoked')}
                            </span>
                          ) : (
                            <UsageBar
                              percent={displayPercent}
                              tone={tone}
                              label={
                                displayPercent == null
                                  ? t('quota.unavailable')
                                  : t('quota.usagePercent', {
                                      n: formatNumber(displayPercent),
                                    })
                              }
                            />
                          )}
                        </TableCell>
                        <TableCell className="text-sm text-muted">
                          {revoked
                            ? t('quota.unavailable')
                            : resetCountdownLabel(resetSource, resetLabels)}
                        </TableCell>
                        <TableCell>
                          {revoked ? (
                            <Badge variant="secondary">
                              {t('quota.keyStatusRevoked')}
                            </Badge>
                          ) : (
                            <Badge variant={stateBadgeVariant(item.state)}>
                              {stateLabel(item.state)}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-end">
                          <Link
                            href={apiKeyUsageHref(item.apiKeyId, {
                              from: 'quota',
                              orgId,
                              projectId,
                              name: item.name,
                            })}
                          >
                            <Button size="sm" variant="ghost">
                              {t('keyUsage.viewUsage')}
                            </Button>
                          </Link>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {overview && overview.totalKeys > 0 ? (
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted">
            {t('quota.paginationSummary', {
              page: formatNumber(overview.page),
              pageSize: formatNumber(overview.pageSize),
              total: formatNumber(overview.totalKeys),
            })}
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={page <= 1 || overviewQuery.isFetching}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              {t('quota.previous')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={page >= totalPages || overviewQuery.isFetching}
              onClick={() =>
                setPage((current) => Math.min(totalPages, current + 1))
              }
            >
              {t('quota.next')}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
