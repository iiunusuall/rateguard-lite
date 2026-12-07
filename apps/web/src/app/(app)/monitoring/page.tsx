'use client';

import Link from 'next/link';
import { useQueries, useQuery } from '@tanstack/react-query';
import { listOrganizations } from '@/features/organizations/api';
import { listProjects } from '@/features/projects/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useI18n } from '@/i18n/provider';

export default function MonitoringPickerPage() {
  const { t } = useI18n();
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
        loading: projectQueries[index]?.isLoading ?? false,
      }));
    }) ?? [];

  const loadingProjects =
    orgsQuery.isLoading || projectQueries.some((q) => q.isLoading);

  return (
    <div className="rg-page">
      <div>
        <h1 className="rg-page-title">{t('monitoring.title')}</h1>
        <p className="rg-page-subtitle">{t('monitoring.subtitle')}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('monitoring.pickerTitle')}</CardTitle>
          <p className="text-sm text-slate-500">{t('monitoring.pickerBody')}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {loadingProjects ? (
            <p className="text-sm text-slate-500">{t('common.loading')}</p>
          ) : null}
          {orgsQuery.isError ? (
            <p className="text-sm text-red-700">{t('dashboard.loadOrgsFailed')}</p>
          ) : null}
          {!loadingProjects && rows.length === 0 ? (
            <div className="space-y-3">
              <p className="text-sm text-slate-600">{t('dashboard.emptyBody')}</p>
              <Link href="/organizations">
                <Button>{t('dashboard.goToOrgs')}</Button>
              </Link>
            </div>
          ) : null}
          {rows.map(({ org, project }) => (
            <div
              key={project.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 px-4 py-3"
            >
              <div>
                <p className="font-medium text-slate-900">{project.name}</p>
                <p className="text-sm text-slate-500">
                  {org.name}
                  {' · '}
                  <span className="ltr-isolate">{project.slug}</span>
                </p>
              </div>
              <Link
                href={`/organizations/${org.id}/projects/${project.id}/monitoring`}
              >
                <Button size="sm">{t('dashboard.openMonitoring')}</Button>
              </Link>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
