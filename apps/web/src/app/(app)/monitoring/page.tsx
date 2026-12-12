'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQueries, useQuery } from '@tanstack/react-query';
import { listOrganizations } from '@/features/organizations/api';
import { listProjects } from '@/features/projects/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import {
  analyticsSectionHref,
  readWorkspaceContext,
  writeWorkspaceContext,
} from '@/features/analytics/workspace-context';
import { useI18n } from '@/i18n/provider';

export default function MonitoringHubPage() {
  const { t } = useI18n();
  const router = useRouter();

  useEffect(() => {
    const stored = readWorkspaceContext();
    if (stored.orgId && stored.projectId) {
      router.replace(analyticsSectionHref('traffic'));
    }
  }, [router]);

  const orgsQuery = useQuery({
    queryKey: ['organizations'],
    queryFn: listOrganizations,
  });

  const projectQueries = useQueries({
    queries: (orgsQuery.data ?? []).map((org) => ({
      queryKey: ['projects', org.id],
      queryFn: () => listProjects(org.id),
      enabled: Boolean(orgsQuery.data),
    })),
  });

  const rows =
    orgsQuery.data?.flatMap((org, index) => {
      const projects = projectQueries[index]?.data ?? [];
      return projects.map((project) => ({
        org,
        project,
      }));
    }) ?? [];

  const loadingProjects =
    orgsQuery.isLoading || projectQueries.some((q) => q.isLoading);

  return (
    <div className="rg-page">
      <PageHeader
        title={t('monitoring.title')}
        description={t('monitoring.subtitle')}
        helpArticleId="feat-analytics"
      />

      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-base">{t('monitoring.pickerTitle')}</CardTitle>
          <p className="text-sm text-muted">{t('monitoring.pickerBody')}</p>
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-2">
          {loadingProjects ? (
            <p className="text-sm text-muted">{t('common.loading')}</p>
          ) : null}
          {orgsQuery.isError ? (
            <p className="text-sm text-danger">{t('dashboard.loadOrgsFailed')}</p>
          ) : null}
          {!loadingProjects && rows.length === 0 ? (
            <div className="space-y-3">
              <p className="text-sm text-muted">{t('dashboard.emptyBody')}</p>
              <Link href="/organizations">
                <Button>{t('dashboard.goToOrgs')}</Button>
              </Link>
            </div>
          ) : null}
          {rows.map(({ org, project }) => (
            <div
              key={project.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3"
            >
              <div>
                <p className="font-medium text-foreground">{project.name}</p>
                <p className="text-sm text-muted">
                  {org.name}
                  {' · '}
                  <span className="ltr-isolate">{project.slug}</span>
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => {
                  writeWorkspaceContext({
                    orgId: org.id,
                    projectId: project.id,
                    range: '24h',
                  });
                  router.push(analyticsSectionHref('traffic'));
                }}
              >
                {t('analyticsNav.openTraffic')}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
