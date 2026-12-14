'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  createContext,
  useContext,
  type ReactNode,
} from 'react';
import { Building2, ShieldAlert } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useAnalyticsWorkspace,
  type AnalyticsWorkspaceState,
} from '@/features/analytics/use-workspace';
import { CopyMonitoringViewLink } from './copy-monitoring-view-link';
import { resolveAnalyticsFeedback } from '@/features/analytics/analytics-feedback';
import type { AnalyticsRangePreset } from '@/features/analytics/api';
import { membershipRoleLabel } from '@/features/organizations/role-label';
import { useI18n } from '@/i18n/provider';

const AnalyticsWorkspaceContext = createContext<AnalyticsWorkspaceState | null>(
  null,
);

export function AnalyticsWorkspaceProvider({
  children,
}: {
  children: ReactNode;
}) {
  const value = useAnalyticsWorkspace();
  return (
    <AnalyticsWorkspaceContext.Provider value={value}>
      {children}
    </AnalyticsWorkspaceContext.Provider>
  );
}

export function useAnalyticsSectionContext() {
  const ctx = useContext(AnalyticsWorkspaceContext);
  if (!ctx) {
    throw new Error(
      'useAnalyticsSectionContext must be used within AnalyticsWorkspaceProvider',
    );
  }
  return ctx;
}

type AnalyticsSectionShellProps = {
  title: string;
  description: string;
  loading?: boolean;
  schemaMissing?: boolean;
  forbidden?: boolean;
  error?: boolean;
  onRetry?: () => void;
  actions?: ReactNode;
  /** Hide the analytics time-range control (e.g. live Redis usage pages). */
  hideRange?: boolean;
  /**
   * When false, org members can view the section without OWNER/ADMIN analytics role.
   * Default true preserves Monitoring & Analytics RBAC.
   */
  requireAnalyticsRole?: boolean;
  helpArticleId?: string;
  children: ReactNode;
};

export function AnalyticsSectionShell({
  title,
  description,
  loading,
  schemaMissing,
  forbidden,
  error,
  onRetry,
  actions,
  hideRange = false,
  requireAnalyticsRole = true,
  helpArticleId,
  children,
}: AnalyticsSectionShellProps) {
  const { t } = useI18n();
  const pathname = usePathname();
  const {
    hydrated,
    orgId,
    setOrgId,
    projectId,
    setProjectId,
    range,
    setRange,
    orgsQuery,
    projectsQuery,
    selectedOrg,
    analyticsAllowed,
    contextReady,
  } = useAnalyticsSectionContext();

  const ranges: Array<{ id: AnalyticsRangePreset; label: string }> = [
    { id: '24h', label: t('monitoring.range24h') },
    { id: '7d', label: t('monitoring.range7d') },
    { id: '30d', label: t('monitoring.range30d') },
  ];

  const requestFeedback =
    contextReady && (!requireAnalyticsRole || analyticsAllowed)
      ? resolveAnalyticsFeedback({
          forbidden: Boolean(forbidden),
          error: Boolean(error),
        })
      : null;

  if (!hydrated || orgsQuery.isLoading) {
    return (
      <div className="rg-page">
        <PageHeader
          title={title}
          description={description}
          helpArticleId={helpArticleId}
        />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (orgsQuery.isError) {
    return (
      <div className="rg-page">
        <PageHeader
          title={title}
          description={description}
          helpArticleId={helpArticleId}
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
          title={title}
          description={description}
          helpArticleId={helpArticleId}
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

  const shareScope =
    !hideRange &&
    contextReady &&
    analyticsAllowed &&
    !projectsQuery.isError &&
    projectsQuery.data?.some((project) => project.id === projectId)
      ? { orgId, projectId, range }
      : null;

  return (
    <div className="rg-page">
      <PageHeader
        title={title}
        description={description}
        actions={
          shareScope ? (
            <>
              {actions}
              {/* Remount when scope changes so pending results can't restore an old link. */}
              <CopyMonitoringViewLink
                key={JSON.stringify([pathname, orgId, projectId, range])}
                scope={shareScope}
              />
            </>
          ) : (
            actions
          )
        }
        helpArticleId={helpArticleId}
      />

      <div className="rg-toolbar rounded-[var(--radius)] border border-border bg-surface p-3">
        <div className="rg-toolbar-field space-y-1">
          <Label htmlFor="analytics-org" className="text-xs text-muted">
            {t('dashboard.organization')}
          </Label>
          <Select
            id="analytics-org"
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
          <Label htmlFor="analytics-project" className="text-xs text-muted">
            {t('dashboard.project')}
          </Label>
          <Select
            id="analytics-project"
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
        {!hideRange ? (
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
                      ? 'rounded-md bg-surface px-2.5 py-1.5 text-xs font-medium text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]'
                      : 'rounded-md px-2.5 py-1.5 text-xs font-medium text-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]'
                  }
                  onClick={() => setRange(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {selectedOrg?.role ? (
          <Badge variant="outline" className="self-center sm:self-end">
            {t('dashboard.role')}: {membershipRoleLabel(selectedOrg.role, t)}
          </Badge>
        ) : null}
      </div>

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

      {contextReady && requireAnalyticsRole && !analyticsAllowed ? (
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

      {contextReady &&
      (!requireAnalyticsRole || analyticsAllowed) &&
      schemaMissing ? (
        <div className="rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning">
          {t('monitoring.schemaMissing')}
        </div>
      ) : null}

      {requestFeedback ? (
        <EmptyState
          icon={ShieldAlert}
          title={
            requestFeedback === 'permission'
              ? t('dashboard.permissionTitle')
              : t('monitoring.loadFailed')
          }
          description={
            requestFeedback === 'permission'
              ? t('dashboard.permissionBody')
              : undefined
          }
          action={
            requestFeedback === 'error' && onRetry ? (
              <Button size="sm" onClick={onRetry}>
                {t('dashboard.retry')}
              </Button>
            ) : requestFeedback === 'permission' ? (
              <p className="text-xs text-muted">
                {t('dashboard.permissionHint')}
              </p>
            ) : null
          }
        />
      ) : null}

      {contextReady &&
      (!requireAnalyticsRole || analyticsAllowed) &&
      loading ? (
        <div className="space-y-3" aria-hidden>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-20 w-full" />
            ))}
          </div>
          <Skeleton className="h-56 w-full" />
        </div>
      ) : null}

      {contextReady &&
      (!requireAnalyticsRole || analyticsAllowed) &&
      !loading &&
      !schemaMissing &&
      !forbidden &&
      !error ? (
        <div className="space-y-4 rounded-[var(--radius)] border border-border bg-surface p-4 md:p-5">
          {children}
        </div>
      ) : null}
    </div>
  );
}
