'use client';

import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ScrollText } from 'lucide-react';
import { getOrganization, listAuditLogs } from '@/features/organizations/api';
import {
  auditActionLabel,
  auditActionOptions,
  auditEntityLabel,
  auditEntityOptions,
} from '@/features/organizations/audit-labels';
import { OrgRouteBreadcrumb } from '@/components/layout/org-route-breadcrumb';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useI18n } from '@/i18n/provider';

export default function OrganizationAuditPage() {
  const params = useParams<{ orgId: string }>();
  const orgId = params.orgId;
  const { t, formatDate } = useI18n();
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');
  const actionOptions = useMemo(() => auditActionOptions(t), [t]);
  const entityOptions = useMemo(() => auditEntityOptions(t), [t]);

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

  if (orgQuery.isLoading) {
    return <p className="text-muted">{t('organization.loading')}</p>;
  }
  if (orgQuery.isError || !orgQuery.data) {
    return <p className="text-danger">{t('organization.unavailable')}</p>;
  }

  const canView =
    orgQuery.data.role === 'OWNER' || orgQuery.data.role === 'ADMIN';
  if (!canView) {
    return <p className="text-danger">{t('organization.unavailable')}</p>;
  }

  const items = auditQuery.data?.items ?? [];
  const showEmpty =
    auditQuery.isSuccess && items.length === 0 && !auditQuery.isFetching;

  return (
    <div className="rg-page">
      <PageHeader
        title={t('audit.title')}
        description={`${orgQuery.data.name} — ${t('audit.subtitle')}`}
        helpArticleId="feat-audit"
        breadcrumb={
          <OrgRouteBreadcrumb
            orgId={orgId}
            orgName={orgQuery.data.name}
            section={t('audit.title')}
          />
        }
      />

      <div className="rounded-xl border border-border bg-surface">
        <div className="sticky top-0 z-10 rounded-t-xl border-b border-border bg-surface/95 px-4 py-3 backdrop-blur-sm">
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="audit-action" className="text-xs">
                {t('audit.filterAction')}
              </Label>
              <Select
                id="audit-action"
                className="h-9 w-full text-sm"
                value={action}
                onChange={(e) => {
                  setAction(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">{t('audit.allActions')}</option>
                {actionOptions.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="audit-entity" className="text-xs">
                {t('audit.filterEntity')}
              </Label>
              <Select
                id="audit-entity"
                className="h-9 w-full text-sm"
                value={entityType}
                onChange={(e) => {
                  setEntityType(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">{t('audit.allEntities')}</option>
                {entityOptions.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </div>

        <div className="p-4">
          {auditQuery.isLoading ? (
            <p className="text-sm text-muted">{t('audit.loading')}</p>
          ) : null}
          {auditQuery.isError ? (
            <p className="text-sm text-danger">{t('audit.loadFailed')}</p>
          ) : null}
          {showEmpty ? (
            <EmptyState icon={ScrollText} title={t('audit.empty')} />
          ) : null}

          {items.length > 0 ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="h-9 text-xs">
                      {t('audit.time')}
                    </TableHead>
                    <TableHead className="h-9 text-xs">
                      {t('audit.actor')}
                    </TableHead>
                    <TableHead className="h-9 text-xs">
                      {t('audit.action')}
                    </TableHead>
                    <TableHead className="h-9 text-xs">
                      {t('audit.entity')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={item.id} className="text-sm">
                      <TableCell className="whitespace-nowrap py-2 text-xs text-muted">
                        {formatDate(item.createdAt)}
                      </TableCell>
                      <TableCell className="py-2 text-xs">
                        {item.actor ? (
                          <span className="ltr-isolate">{item.actor.email}</span>
                        ) : (
                          t('audit.system')
                        )}
                      </TableCell>
                      <TableCell className="max-w-[16rem] whitespace-normal break-words py-2 text-xs">
                        {auditActionLabel(item.action, t)}
                      </TableCell>
                      <TableCell className="max-w-[16rem] whitespace-normal break-words py-2 text-xs">
                        {item.entityType
                          ? auditEntityLabel(item.entityType, t)
                          : '—'}
                        {item.entityId ? (
                          <span className="ms-1 font-mono text-[11px] text-muted ltr-isolate">
                            {item.entityId.slice(0, 8)}…
                          </span>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}

          {auditQuery.data ? (
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-3">
              <Button
                size="sm"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {t('audit.previous')}
              </Button>
              <p className="text-xs text-muted">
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
        </div>
      </div>
    </div>
  );
}
