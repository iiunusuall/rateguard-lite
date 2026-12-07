'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { writeWorkspaceContext } from '@/features/analytics/workspace-context';
import { useI18n } from '@/i18n/provider';

/**
 * Backward-compatible entry for the legacy project monitoring route.
 * Persists workspace context and redirects to Traffic Overview.
 */
export default function LegacyProjectMonitoringRedirect() {
  const params = useParams<{ orgId: string; projectId: string }>();
  const router = useRouter();
  const { t } = useI18n();

  useEffect(() => {
    writeWorkspaceContext({
      orgId: params.orgId,
      projectId: params.projectId,
      range: '24h',
    });
    router.replace(
      `/monitoring/traffic?orgId=${encodeURIComponent(params.orgId)}&projectId=${encodeURIComponent(params.projectId)}`,
    );
  }, [params.orgId, params.projectId, router]);

  return (
    <p className="text-sm text-muted">{t('common.loading')}</p>
  );
}
