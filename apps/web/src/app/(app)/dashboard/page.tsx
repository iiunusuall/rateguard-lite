'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  GatewayEventCategory,
  MembershipRole,
  OrganizationDto,
} from '@rateguard/shared';
import {
  Activity,
  Building2,
  CheckCircle2,
  Clock3,
  Gauge,
  KeyRound,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldBan,
  XCircle,
} from 'lucide-react';
import { listOrganizations } from '@/features/organizations/api';
import { membershipRoleLabel } from '@/features/organizations/role-label';
import { listProjects } from '@/features/projects/api';
import { listApiKeys } from '@/features/api-keys/api';
import { listUpstreams } from '@/features/upstreams/api';
import {
  fetchActivity,
  fetchAnalyticsOverview,
  fetchAnalyticsTimeseries,
  type AnalyticsRangePreset,
} from '@/features/analytics/api';
import { PlatformHealthStrip } from '@/features/health/platform-health-strip';
import { PLATFORM_HEALTH_QUERY_KEY } from '@/features/health/use-platform-health';
import { PageHeader } from '@/components/ui/page-header';
import { MetricCard } from '@/components/ui/metric-card';
import { SimpleBarChart } from '@/components/ui/simple-chart';
import { TrafficTimeseriesChart } from '@/components/ui/traffic-chart';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiError } from '@/lib/api';
import {
  resolveAnalyticsFeedback,
  shouldShowDashboardMetrics,
} from '@/features/analytics/analytics-feedback';
import { useI18n } from '@/i18n/provider';
import {
  readWorkspaceContext,
  writeWorkspaceContext,
} from '@/features/analytics/workspace-context';
import { GettingStartedPanel } from '@/features/onboarding/getting-started-panel';

function canViewAnalytics(role: MembershipRole | undefined) {
  return role === 'OWNER' || role === 'ADMIN';
}

function canListProjectResources(role: MembershipRole | undefined) {
  return role === 'OWNER' || role === 'ADMIN' || role === 'MEMBER';
}

function formatBucketLabel(iso: string, locale: string) {
  const date = new Date(iso);
  return new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : 'en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
  }).format(date);
}

function categoryLabel(
  category: string,
  t: ReturnType<typeof useI18n>['t'],
): string {
  const map: Record<GatewayEventCategory, Parameters<typeof t>[0]> = {
    SUCCESS: 'dashboard.categorySuccess',
    CLIENT_AUTH: 'dashboard.categoryClientAuth',
    RATE_LIMITED: 'dashboard.categoryRateLimited',
    UPSTREAM_ERROR: 'dashboard.categoryUpstream',
    GATEWAY_ERROR: 'dashboard.categoryGateway',
  };
  const key = map[category as GatewayEventCategory];
  return key ? t(key) : category;
}

function DashboardSkeleton() {
  return (
    <div className="space-y-3" aria-hidden>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, index) => (
          <Skeleton key={index} className="h-20 w-full" />
        ))}
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-56 w-full" />
      </div>
      <Skeleton className="h-60 w-full" />
    </div>
  );
}

export default function DashboardPage() {
  const { t, formatNumber, formatDate, locale } = useI18n();
  const queryClient = useQueryClient();
  const [orgId, setOrgId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [range, setRange] = useState<AnalyticsRangePreset>('24h');
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const stored = readWorkspaceContext();
    if (stored.orgId) setOrgId(stored.orgId);
    if (stored.projectId) setProjectId(stored.projectId);
    if (stored.range) setRange(stored.range);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    writeWorkspaceContext({ orgId, projectId, range });
  }, [hydrated, orgId, projectId, range]);

  const orgsQuery = useQuery({
    queryKey: ['organizations'],
    queryFn: listOrganizations,
  });

  const selectedOrg: OrganizationDto | undefined = useMemo(
    () => orgsQuery.data?.find((org) => org.id === orgId),
    [orgsQuery.data, orgId],
  );

  useEffect(() => {
    if (!orgsQuery.data?.length) return;
    if (orgId && orgsQuery.data.some((org) => org.id === orgId)) return;
    setOrgId(orgsQuery.data[0].id);
  }, [orgsQuery.data, orgId]);

  const projectsQuery = useQuery({
    queryKey: ['projects', orgId],
    queryFn: () => listProjects(orgId),
    enabled: Boolean(orgId),
  });

  useEffect(() => {
    if (!projectsQuery.data) return;
    if (
      projectId &&
      projectsQuery.data.some((project) => project.id === projectId)
    ) {
      return;
    }
    setProjectId(projectsQuery.data[0]?.id ?? '');
  }, [projectsQuery.data, projectId]);

  const analyticsAllowed = canViewAnalytics(selectedOrg?.role);
  const resourcesAllowed = canListProjectResources(selectedOrg?.role);
  const contextReady = Boolean(orgId && projectId);

  const overviewQuery = useQuery({
    queryKey: ['analytics', 'overview', orgId, projectId, range],
    queryFn: () => fetchAnalyticsOverview(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
  });

  const timeseriesQuery = useQuery({
    queryKey: ['analytics', 'timeseries', orgId, projectId, range],
    queryFn: () => fetchAnalyticsTimeseries(orgId, projectId, range),
    enabled: contextReady && analyticsAllowed,
  });

  const activityQuery = useQuery({
    queryKey: ['analytics', 'activity', orgId, projectId, range, 1],
    queryFn: () => fetchActivity(orgId, projectId, range, 1),
    enabled: contextReady && analyticsAllowed,
  });

  const keysQuery = useQuery({
    queryKey: ['api-keys', orgId, projectId],
    queryFn: () => listApiKeys(orgId, projectId),
    enabled: contextReady && resourcesAllowed,
  });

  const upstreamsQuery = useQuery({
    queryKey: ['upstreams', orgId, projectId],
    queryFn: () => listUpstreams(orgId, projectId),
    enabled: contextReady && resourcesAllowed,
  });

  const refreshAll = useCallback(() => {
    void orgsQuery.refetch();
    void projectsQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: PLATFORM_HEALTH_QUERY_KEY });
    if (contextReady && analyticsAllowed) {
      void overviewQuery.refetch();
      void timeseriesQuery.refetch();
      void activityQuery.refetch();
    }
    if (contextReady && resourcesAllowed) {
      void keysQuery.refetch();
      void upstreamsQuery.refetch();
    }
  }, [
    activityQuery,
    analyticsAllowed,
    contextReady,
    keysQuery,
    orgsQuery,
    overviewQuery,
    projectsQuery,
    queryClient,
    resourcesAllowed,
    timeseriesQuery,
    upstreamsQuery,
  ]);

  const trafficPoints = useMemo(
    () =>
      (timeseriesQuery.data?.points ?? []).map((point) => ({
        timestamp: point.timestamp,
        label: formatBucketLabel(point.timestamp, locale),
        total: point.total,
        successful: point.successful,
        failed: point.failed,
        rateLimited: point.rateLimited,
      })),
    [timeseriesQuery.data?.points, locale],
  );

  const errorPoints = useMemo(
    () =>
      (timeseriesQuery.data?.points ?? []).map((point) => ({
        label: formatBucketLabel(point.timestamp, locale),
        value: point.failed,
        secondary: point.rateLimited,
      })),
    [timeseriesQuery.data?.points, locale],
  );

  const activeKeys = (keysQuery.data ?? []).filter(
    (key) => key.status === 'ACTIVE',
  ).length;
  const activeUpstreams = (upstreamsQuery.data ?? []).filter(
    (upstream) => upstream.status === 'ACTIVE',
  ).length;

  const schemaMissing =
    overviewQuery.error instanceof ApiError &&
    overviewQuery.error.status === 503;
  const analyticsForbidden =
    overviewQuery.error instanceof ApiError &&
    overviewQuery.error.status === 403;
  const analyticsError =
    overviewQuery.isError && !schemaMissing && !analyticsForbidden;
  const analyticsFeedback = resolveAnalyticsFeedback({
    forbidden: analyticsForbidden,
    error: analyticsError,
  });

  const totals = overviewQuery.data?.totals;
  const hasActivity = (totals?.requests ?? 0) > 0;
  const metricsLoading =
    analyticsAllowed &&
    contextReady &&
    (overviewQuery.isLoading ||
      timeseriesQuery.isLoading ||
      activityQuery.isLoading ||
      keysQuery.isLoading ||
      upstreamsQuery.isLoading);
  const showMetrics = shouldShowDashboardMetrics({
    analyticsAllowed,
    contextReady,
    schemaMissing,
    metricsLoading,
    overviewIsError: overviewQuery.isError,
  });

  const ranges: Array<{ id: AnalyticsRangePreset; label: string }> = [
    { id: '24h', label: t('dashboard.range24h') },
    { id: '7d', label: t('dashboard.range7d') },
    { id: '30d', label: t('dashboard.range30d') },
  ];

  const contextToolbar = (
    <div className="rg-toolbar">
      <div className="rg-toolbar-field space-y-1">
        <Label htmlFor="dashboard-org" className="text-xs text-muted">
          {t('dashboard.organization')}
        </Label>
        <Select
          id="dashboard-org"
          className="h-9 w-full"
          value={orgId}
          onChange={(event) => {
            setOrgId(event.target.value);
            setProjectId('');
          }}
        >
          {(orgsQuery.data ?? []).map((org) => (
            <option key={org.id} value={org.id}>
              {org.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="rg-toolbar-field space-y-1">
        <Label htmlFor="dashboard-project" className="text-xs text-muted">
          {t('dashboard.project')}
        </Label>
        <Select
          id="dashboard-project"
          className="h-9 w-full"
          value={projectId}
          disabled={projectsQuery.isLoading || !orgId}
          onChange={(event) => setProjectId(event.target.value)}
        >
          {(projectsQuery.data ?? []).length === 0 ? (
            <option value="">{t('dashboard.selectProject')}</option>
          ) : null}
          {(projectsQuery.data ?? []).map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="space-y-1">
        <p className="text-xs text-muted">{t('dashboard.rangeLabel')}</p>
        <div
          className="rg-range-group"
          role="group"
          aria-label={t('dashboard.rangeLabel')}
        >
          {ranges.map((item) => (
            <button
              key={item.id}
              type="button"
              className={
                range === item.id
                  ? 'rounded-md bg-primary-soft px-2.5 py-1.5 text-xs font-medium text-primary-soft-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]'
                  : 'rounded-md px-2.5 py-1.5 text-xs font-medium text-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]'
              }
              onClick={() => setRange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      {selectedOrg?.role ? (
        <Badge variant="outline" className="self-center sm:self-end">
          {t('dashboard.role')}: {membershipRoleLabel(selectedOrg.role, t)}
        </Badge>
      ) : null}
    </div>
  );

  if (orgsQuery.isLoading || !hydrated) {
    return (
      <div className="rg-page">
        <PageHeader
          title={t('dashboard.title')}
          description={t('dashboard.subtitle')}
          helpArticleId="platform-overview"
        />
        <DashboardSkeleton />
      </div>
    );
  }

  if (orgsQuery.isError) {
    return (
      <div className="rg-page">
        <PageHeader
          title={t('dashboard.title')}
          description={t('dashboard.subtitle')}
          helpArticleId="platform-overview"
        />
        <EmptyState
          icon={Building2}
          title={t('dashboard.loadOrgsFailed')}
          action={
            <Button size="sm" onClick={() => void orgsQuery.refetch()}>
              {t('dashboard.retry')}
            </Button>
          }
        />
      </div>
    );
  }

  if ((orgsQuery.data?.length ?? 0) === 0) {
    return (
      <div className="rg-page">
        <PageHeader
          title={t('dashboard.title')}
          description={t('dashboard.subtitle')}
          helpArticleId="platform-overview"
        />
        <EmptyState
          icon={Building2}
          title={t('dashboard.emptyTitle')}
          description={t('dashboard.emptyBody')}
          action={
            <Link href="/organizations">
              <Button>{t('dashboard.goToOrgs')}</Button>
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="rg-page">
      <PageHeader
        title={t('dashboard.title')}
        description={t('dashboard.subtitle')}
        helpArticleId="platform-overview"
        actions={
          <>
            {contextReady ? (
              <Link href={`/organizations/${orgId}/projects/${projectId}`}>
                <Button size="sm" variant="secondary">
                  {t('dashboard.openProject')}
                </Button>
              </Link>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              onClick={refreshAll}
              aria-label={t('dashboard.refresh')}
            >
              <RefreshCw className="h-4 w-4" />
              <span className="hidden sm:inline">{t('dashboard.refresh')}</span>
            </Button>
          </>
        }
      />

      <section className="space-y-3" aria-label={t('nav.workspace')}>
        {contextToolbar}
        <PlatformHealthStrip />
      </section>

      <section className="space-y-3" aria-label={t('gettingStarted.title')}>
        <GettingStartedPanel
          role={selectedOrg?.role}
          orgId={orgId}
          projectId={projectId}
          organizationCount={orgsQuery.data?.length ?? 0}
          projectCount={projectsQuery.data?.length ?? 0}
          upstreamCount={upstreamsQuery.data?.length ?? 0}
          bearerConfigured={(upstreamsQuery.data ?? []).some(
            (upstream) => upstream.authConfigured,
          )}
          apiKeyCount={keysQuery.data?.length ?? 0}
          hasTraffic={hasActivity}
          upstreamSlug={
            upstreamsQuery.data?.find((upstream) => upstream.status === 'ACTIVE')
              ?.slug ?? 'your-upstream'
          }
        />
        <div className="flex justify-end">
          <Link
            href="/learn/getting-started"
            className="text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]"
          >
            {t('help.continueLearning')} →
          </Link>
        </div>
      </section>

      <section className="space-y-3">
      {!projectsQuery.isLoading &&
      (projectsQuery.data?.length ?? 0) === 0 &&
      orgId ? (
        <EmptyState
          icon={Building2}
          title={t('dashboard.noProjects')}
          action={
            <Link href={`/organizations/${orgId}`}>
              <Button size="sm">{t('dashboard.createProject')}</Button>
            </Link>
          }
        />
      ) : null}

      {contextReady && !analyticsAllowed ? (
        <EmptyState
          icon={ShieldAlert}
          title={t('dashboard.permissionTitle')}
          description={t('dashboard.permissionBody')}
          action={
            <p className="text-xs text-muted">
              {t('dashboard.permissionHint')}
            </p>
          }
        />
      ) : null}

      {contextReady && analyticsAllowed && schemaMissing ? (
        <Card>
          <CardContent className="py-4 text-sm text-warning">
            {t('dashboard.schemaMissing')}
          </CardContent>
        </Card>
      ) : null}

      {contextReady &&
      analyticsAllowed &&
      analyticsFeedback === 'permission' ? (
        <EmptyState
          icon={ShieldAlert}
          title={t('dashboard.permissionTitle')}
          description={t('dashboard.permissionBody')}
          action={
            <p className="text-xs text-muted">
              {t('dashboard.permissionHint')}
            </p>
          }
        />
      ) : null}

      {contextReady && analyticsAllowed && analyticsFeedback === 'error' ? (
        <EmptyState
          icon={Activity}
          title={t('dashboard.loadMetricsFailed')}
          action={
            <Button size="sm" onClick={() => void overviewQuery.refetch()}>
              {t('dashboard.retry')}
            </Button>
          }
        />
      ) : null}

      {contextReady && analyticsAllowed && metricsLoading ? (
        <DashboardSkeleton />
      ) : null}

      {showMetrics ? (
        <>
          {overviewQuery.isSuccess && !hasActivity ? (
            <EmptyState
              icon={Activity}
              title={t('dashboard.emptyActivityTitle')}
              description={t('dashboard.emptyActivityBody')}
            />
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <MetricCard
              icon={Gauge}
              label={t('dashboard.requests')}
              value={formatNumber(totals?.requests ?? 0)}
            />
            <MetricCard
              icon={CheckCircle2}
              label={t('dashboard.successful')}
              value={formatNumber(totals?.successful ?? 0)}
              tone="success"
            />
            <MetricCard
              icon={XCircle}
              label={t('dashboard.failed')}
              value={formatNumber(totals?.failed ?? 0)}
              tone="danger"
            />
            <MetricCard
              icon={ShieldBan}
              label={t('dashboard.rateLimited')}
              value={formatNumber(totals?.rateLimited ?? 0)}
              tone="warning"
            />
            <MetricCard
              icon={Clock3}
              label={t('dashboard.avgLatency')}
              value={
                totals?.averageLatencyMs == null
                  ? '—'
                  : `${formatNumber(totals.averageLatencyMs)} ${t('dashboard.ms')}`
              }
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <MetricCard
              icon={KeyRound}
              label={t('dashboard.activeKeys')}
              value={keysQuery.isError ? '—' : formatNumber(activeKeys)}
              hint={
                keysQuery.isError ? t('dashboard.loadKeysFailed') : undefined
              }
            />
            <MetricCard
              icon={Server}
              label={t('dashboard.activeUpstreams')}
              value={
                upstreamsQuery.isError ? '—' : formatNumber(activeUpstreams)
              }
              hint={
                upstreamsQuery.isError
                  ? t('dashboard.loadUpstreamsFailed')
                  : undefined
              }
            />
          </div>

          <Card className="min-w-0">
            <CardHeader className="flex flex-row items-center justify-between gap-3 p-4 pb-2">
              <CardTitle className="text-sm font-semibold tracking-tight">
                {t('dashboard.trafficTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <TrafficTimeseriesChart
                points={trafficPoints}
                emptyLabel={t('dashboard.chartEmpty')}
                rangeFrom={timeseriesQuery.data?.range?.from}
                rangeTo={timeseriesQuery.data?.range?.to}
                bucketHours={timeseriesQuery.data?.bucketHours}
                labels={{
                  total: t('dashboard.trafficPrimary'),
                  successful: t('dashboard.successful'),
                  failed: t('dashboard.failed'),
                  rateLimited: t('dashboard.rateLimited'),
                }}
                height={188}
              />
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-sm font-semibold tracking-tight">
                {t('dashboard.errorTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <SimpleBarChart
                points={errorPoints}
                emptyLabel={t('dashboard.chartEmpty')}
                primaryLabel={t('dashboard.errorPrimary')}
                secondaryLabel={t('dashboard.errorSecondary')}
                height={160}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-sm font-semibold tracking-tight">
                {t('dashboard.activityTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              {activityQuery.isError ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-danger">
                    {t('dashboard.loadMetricsFailed')}
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void activityQuery.refetch()}
                  >
                    {t('dashboard.retry')}
                  </Button>
                </div>
              ) : null}
              {!activityQuery.isError &&
              (activityQuery.data?.items.length ?? 0) === 0 ? (
                <p className="py-6 text-center text-sm text-muted">
                  {t('dashboard.activityEmpty')}
                </p>
              ) : null}
              {(activityQuery.data?.items.length ?? 0) > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('dashboard.time')}</TableHead>
                      <TableHead>{t('dashboard.method')}</TableHead>
                      <TableHead>{t('dashboard.path')}</TableHead>
                      <TableHead>{t('dashboard.status')}</TableHead>
                      <TableHead>{t('dashboard.category')}</TableHead>
                      <TableHead>{t('dashboard.latency')}</TableHead>
                      <TableHead>{t('dashboard.key')}</TableHead>
                      <TableHead>{t('dashboard.upstream')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activityQuery.data?.items.map((item) => (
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
                          <span className="ltr-isolate break-all">
                            {item.path}
                          </span>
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
                        <TableCell>
                          {categoryLabel(item.category, t)}
                        </TableCell>
                        <TableCell>
                          {item.latencyMs == null
                            ? '—'
                            : `${formatNumber(item.latencyMs)} ${t('dashboard.ms')}`}
                        </TableCell>
                        <TableCell>
                          {item.apiKey ? (
                            <span className="ltr-isolate">
                              {item.apiKey.name}
                              {item.apiKey.keyPrefix
                                ? ` (${item.apiKey.keyPrefix}…)`
                                : ''}
                            </span>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell>
                          {item.upstream?.name ?? item.upstreamSlug ?? '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : null}
            </CardContent>
          </Card>
        </>
      ) : null}

      {contextReady && resourcesAllowed && !analyticsAllowed ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <MetricCard
            label={t('dashboard.activeKeys')}
            value={
              keysQuery.isLoading
                ? '…'
                : keysQuery.isError
                  ? '—'
                  : formatNumber(activeKeys)
            }
            hint={keysQuery.isError ? t('dashboard.loadKeysFailed') : undefined}
          />
          <MetricCard
            label={t('dashboard.activeUpstreams')}
            value={
              upstreamsQuery.isLoading
                ? '…'
                : upstreamsQuery.isError
                  ? '—'
                  : formatNumber(activeUpstreams)
            }
            hint={
              upstreamsQuery.isError
                ? t('dashboard.loadUpstreamsFailed')
                : undefined
            }
          />
        </div>
      ) : null}
      </section>
    </div>
  );
}
