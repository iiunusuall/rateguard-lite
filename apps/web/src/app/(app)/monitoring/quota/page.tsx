'use client';

import { Suspense } from 'react';
import {
  AnalyticsSectionShell,
  AnalyticsWorkspaceProvider,
  useAnalyticsSectionContext,
} from '@/features/analytics/analytics-section-shell';
import { QuotaCenter } from '@/features/quota/quota-center';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/i18n/provider';

function QuotaContent() {
  const { t } = useI18n();
  const {
    orgId,
    projectId,
    range,
    selectedOrg,
    projectsQuery,
    analyticsAllowed,
    contextReady,
  } = useAnalyticsSectionContext();

  const projectName =
    projectsQuery.data?.find((project) => project.id === projectId)?.name ??
    undefined;

  return (
    <AnalyticsSectionShell
      title={t('analyticsNav.quota')}
      description={t('analyticsNav.quotaDescription')}
      helpArticleId="feat-quota"
    >
      <QuotaCenter
        orgId={orgId}
        projectId={projectId}
        range={range}
        orgName={selectedOrg?.name}
        projectName={projectName}
        enabled={contextReady && analyticsAllowed}
      />
    </AnalyticsSectionShell>
  );
}

export default function QuotaMonitoringPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <AnalyticsWorkspaceProvider>
        <QuotaContent />
      </AnalyticsWorkspaceProvider>
    </Suspense>
  );
}
