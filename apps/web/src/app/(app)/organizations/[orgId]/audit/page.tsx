'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { getOrganization, listAuditLogs } from '@/features/organizations/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useI18n } from '@/i18n/provider';

const ACTION_OPTIONS = [
  'ORG_CREATED',
  'ORG_UPDATED',
  'MEMBER_ADDED',
  'MEMBER_REMOVED',
  'MEMBER_ROLE_CHANGED',
  'INVITATION_CREATED',
  'INVITATION_REVOKED',
  'INVITATION_ACCEPTED',
  'INVITATION_RESENT',
  'INVITATION_EMAIL_SENT',
  'INVITATION_EMAIL_FAILED',
];

export default function OrganizationAuditPage() {
  const params = useParams<{ orgId: string }>();
  const orgId = params.orgId;
  const { t, formatDate } = useI18n();
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');

  const orgQuery = useQuery({
    queryKey: ['organization', orgId],
    queryFn: () => getOrganization(orgId),
  });

  const auditQuery = useQuery({
    queryKey: ['audit', orgId, page, action, entityType],
    queryFn: () =>
      listAuditLogs(orgId, {
        page,
        pageSize: 20,
        action: action || undefined,
        entityType: entityType || undefined,
      }),
    enabled: Boolean(orgQuery.data),
  });

  const entityOptions = useMemo(
    () => ['Organization', 'Membership', 'OrganizationInvitation', 'ApiKey', 'Upstream', 'RateLimitPolicy'],
    [],
  );

  if (orgQuery.isLoading) {
    return <p className="text-slate-500">{t('organization.loading')}</p>;
  }
  if (orgQuery.isError || !orgQuery.data) {
    return <p className="text-red-700">{t('organization.unavailable')}</p>;
  }

  const canView =
    orgQuery.data.role === 'OWNER' || orgQuery.data.role === 'ADMIN';
  if (!canView) {
    return <p className="text-red-700">{t('organization.unavailable')}</p>;
  }

  return (
    <div className="rg-page">
      <div>
        <p className="text-sm text-slate-500">
          <Link href={`/organizations/${orgId}`} className="hover:underline">
            {t('audit.backToOrg')}
          </Link>
        </p>
        <h1 className="rg-page-title mt-1">{t('audit.title')}</h1>
        <p className="rg-page-subtitle">
          {orgQuery.data.name} — {t('audit.subtitle')}
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <label className="text-sm text-slate-600">
          <span className="mb-1 block">{t('audit.filterAction')}</span>
          <select
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
          >
            <option value="">{t('audit.allActions')}</option>
            {ACTION_OPTIONS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-slate-600">
          <span className="mb-1 block">{t('audit.filterEntity')}</span>
          <select
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
            value={entityType}
            onChange={(e) => {
              setEntityType(e.target.value);
              setPage(1);
            }}
          >
            <option value="">{t('audit.allEntities')}</option>
            {entityOptions.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('audit.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          {auditQuery.isLoading ? (
            <p className="text-slate-500">{t('audit.loading')}</p>
          ) : null}
          {auditQuery.isError ? (
            <p className="text-red-700">{t('audit.loadFailed')}</p>
          ) : null}
          {(auditQuery.data?.items.length ?? 0) === 0 && !auditQuery.isLoading ? (
            <p className="text-sm text-slate-500">{t('audit.empty')}</p>
          ) : null}

          {(auditQuery.data?.items.length ?? 0) > 0 ? (
            <div className="overflow-x-auto">
              <table className="min-w-full text-start text-sm">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-2 py-2 font-medium">{t('audit.time')}</th>
                    <th className="px-2 py-2 font-medium">{t('audit.actor')}</th>
                    <th className="px-2 py-2 font-medium">{t('audit.action')}</th>
                    <th className="px-2 py-2 font-medium">{t('audit.entity')}</th>
                  </tr>
                </thead>
                <tbody>
                  {auditQuery.data?.items.map((item) => (
                    <tr key={item.id} className="border-b border-slate-100">
                      <td className="whitespace-nowrap px-2 py-2">
                        {formatDate(item.createdAt)}
                      </td>
                      <td className="px-2 py-2">
                        {item.actor ? (
                          <span className="ltr-isolate">{item.actor.email}</span>
                        ) : (
                          t('audit.system')
                        )}
                      </td>
                      <td className="px-2 py-2 font-mono text-xs ltr-isolate">
                        {item.action}
                      </td>
                      <td className="px-2 py-2">
                        {item.entityType ?? '—'}
                        {item.entityId ? (
                          <span className="ms-1 font-mono text-xs text-slate-500 ltr-isolate">
                            {item.entityId.slice(0, 8)}…
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {auditQuery.data ? (
            <div className="mt-4 flex items-center justify-between gap-3">
              <Button
                size="sm"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {t('audit.previous')}
              </Button>
              <p className="text-sm text-slate-500">
                {t('audit.page', { page })}
              </p>
              <Button
                size="sm"
                variant="secondary"
                disabled={
                  page * auditQuery.data.pageSize >= auditQuery.data.total
                }
                onClick={() => setPage((p) => p + 1)}
              >
                {t('audit.next')}
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
