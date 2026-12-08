'use client';

import { Suspense, useEffect, useMemo } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import {
  AnalyticsSectionShell,
  AnalyticsWorkspaceProvider,
  useAnalyticsSectionContext,
} from '@/features/analytics/analytics-section-shell';
import {
  readWorkspaceContext,
  writeWorkspaceContext,
} from '@/features/analytics/workspace-context';
import { ApiKeyUsageDetail } from '@/features/quota/api-key-usage-detail';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/i18n/provider';

function KeyUsageContent() {
  const { t } = useI18n();
  const params = useParams<{ apiKeyId: string }>();
  const searchParams = useSearchParams();
  const { orgId, projectId, setOrgId, setProjectId } =
    useAnalyticsSectionContext();

  const apiKeyId = decodeURIComponent(params.apiKeyId ?? '');
  const from = searchParams.get('from');
  const queryOrgId = searchParams.get('orgId');
  const queryProjectId = searchParams.get('projectId');
  const displayName = searchParams.get('name') ?? undefined;

  useEffect(() => {
    if (queryOrgId) setOrgId(queryOrgId);
    if (queryProjectId) setProjectId(queryProjectId);
    if (queryOrgId || queryProjectId) {
      const stored = readWorkspaceContext();
      writeWorkspaceContext({
        orgId: queryOrgId || stored.orgId || '',
        projectId: queryProjectId || stored.projectId || '',
        range: stored.range ?? '24h',
      });
    }
  }, [queryOrgId, queryProjectId, setOrgId, setProjectId]);

  const resolvedOrgId = queryOrgId || orgId;
  const resolvedProjectId = queryProjectId || projectId;

  const back = useMemo(() => {
    if (from === 'management' && resolvedOrgId && resolvedProjectId) {
      return {
        href: `/organizations/${resolvedOrgId}/projects/${resolvedProjectId}`,
        label: t('keyUsage.backToManagement'),
      };
    }
    return {
      href: '/monitoring/quota',
      label: t('keyUsage.backToQuota'),
    };
  }, [from, resolvedOrgId, resolvedProjectId, t]);

  return (
    <AnalyticsSectionShell
      title={t('keyUsage.title')}
      description={t('keyUsage.description')}
      hideRange
      requireAnalyticsRole={false}
    >
      {apiKeyId ? (
        <ApiKeyUsageDetail
          apiKeyId={apiKeyId}
          displayName={displayName}
          orgId={resolvedOrgId || undefined}
          projectId={resolvedProjectId || undefined}
          backHref={back.href}
          backLabel={back.label}
        />
      ) : null}
    </AnalyticsSectionShell>
  );
}

export default function ApiKeyUsagePage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <AnalyticsWorkspaceProvider>
        <KeyUsageContent />
      </AnalyticsWorkspaceProvider>
    </Suspense>
  );
}
