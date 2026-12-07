'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Activity, Building2, KeyRound } from 'lucide-react';
import { listOrganizations } from '@/features/organizations/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/provider';

export default function DashboardPage() {
  const { t } = useI18n();
  const orgsQuery = useQuery({
    queryKey: ['organizations'],
    queryFn: listOrganizations,
  });

  return (
    <div className="rg-page">
      <div>
        <h1 className="rg-page-title">{t('dashboard.title')}</h1>
        <p className="rg-page-subtitle">{t('dashboard.subtitle')}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm font-medium text-slate-600">
              <Building2 className="h-4 w-4" aria-hidden />
              {t('dashboard.shortcutsTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-600">
            <p>{t('dashboard.shortcutOrgs')}</p>
            <Link href="/organizations">
              <Button size="sm" variant="secondary">
                {t('nav.organizations')}
              </Button>
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm font-medium text-slate-600">
              <KeyRound className="h-4 w-4" aria-hidden />
              {t('nav.apiKeys')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-600">
            <p>{t('dashboard.shortcutKeys')}</p>
            <Link href="/organizations">
              <Button size="sm" variant="secondary">
                {t('dashboard.goToOrgs')}
              </Button>
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm font-medium text-slate-600">
              <Activity className="h-4 w-4" aria-hidden />
              {t('nav.monitoring')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-600">
            <p>{t('dashboard.shortcutMonitor')}</p>
            <Link href="/monitoring">
              <Button size="sm" variant="secondary">
                {t('dashboard.openMonitoring')}
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>

      <div>
        <h2 className="text-lg font-semibold text-slate-900">
          {t('dashboard.workspaceTitle')}
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          {t('dashboard.workspaceBody')}
        </p>
      </div>

      {orgsQuery.isLoading ? (
        <p className="text-slate-500">{t('dashboard.loadingOrgs')}</p>
      ) : null}
      {orgsQuery.isError ? (
        <p className="text-red-700">{t('dashboard.loadOrgsFailed')}</p>
      ) : null}

      {!orgsQuery.isLoading && (orgsQuery.data?.length ?? 0) === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('dashboard.emptyTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-4 text-sm text-slate-600">
              {t('dashboard.emptyBody')}
            </p>
            <Link href="/organizations">
              <Button>{t('dashboard.goToOrgs')}</Button>
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        {orgsQuery.data?.map((org) => (
          <Card key={org.id}>
            <CardHeader>
              <CardTitle>{org.name}</CardTitle>
              <p className="text-sm text-slate-500">
                <span className="ltr-isolate">{org.slug}</span>
                {' · '}
                {org.role}
              </p>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Link href={`/organizations/${org.id}`}>
                <Button variant="secondary" size="sm">
                  {t('dashboard.openOrg')}
                </Button>
              </Link>
              <Link href="/monitoring">
                <Button variant="ghost" size="sm">
                  {t('dashboard.openMonitoring')}
                </Button>
              </Link>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
