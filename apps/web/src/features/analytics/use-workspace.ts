'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import type { MembershipRole, OrganizationDto } from '@rateguard/shared';
import { listOrganizations } from '@/features/organizations/api';
import { listProjects } from '@/features/projects/api';
import type { AnalyticsRangePreset } from '@/features/analytics/api';
import {
  readWorkspaceContext,
  writeWorkspaceContext,
} from '@/features/analytics/workspace-context';

export function canViewAnalytics(role: MembershipRole | undefined) {
  return role === 'OWNER' || role === 'ADMIN';
}

export function useAnalyticsWorkspace() {
  const searchParams = useSearchParams();
  const [orgId, setOrgId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [range, setRange] = useState<AnalyticsRangePreset>('24h');
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const stored = readWorkspaceContext();
    const queryOrg = searchParams.get('orgId');
    const queryProject = searchParams.get('projectId');
    const queryRange = searchParams.get('range');

    setOrgId(queryOrg || stored.orgId || '');
    setProjectId(queryProject || stored.projectId || '');
    if (queryRange === '24h' || queryRange === '7d' || queryRange === '30d') {
      setRange(queryRange);
    } else if (stored.range) {
      setRange(stored.range);
    }
    setHydrated(true);
  }, [searchParams]);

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

  return {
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
    analyticsAllowed: canViewAnalytics(selectedOrg?.role),
    contextReady: Boolean(orgId && projectId),
  };
}

export type AnalyticsWorkspaceState = ReturnType<typeof useAnalyticsWorkspace>;
