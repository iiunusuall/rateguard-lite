import { readWorkspaceContext } from '@/features/analytics/workspace-context';

/**
 * Learn workflow hrefs may be literal paths or workspace tokens:
 * - workspace:project | policies | upstreams | webhooks (need org+project)
 * - workspace:members | audit (need org)
 * When context is missing, fall back to dashboard/orgs with guidance flags.
 */
export type ResolvedWorkflowHref = {
  href: string;
  /** True when the operator still needs to pick org/project before the labeled tool opens. */
  needsWorkspace: boolean;
};

export function resolveLearnWorkflowHref(rawHref: string): ResolvedWorkflowHref {
  if (!rawHref.startsWith('workspace:')) {
    return { href: rawHref, needsWorkspace: false };
  }

  const kind = rawHref.slice('workspace:'.length);
  const { orgId, projectId } = readWorkspaceContext();

  switch (kind) {
    case 'project':
      if (orgId && projectId) {
        return {
          href: `/organizations/${orgId}/projects/${projectId}`,
          needsWorkspace: false,
        };
      }
      if (orgId) {
        return { href: `/organizations/${orgId}`, needsWorkspace: false };
      }
      return { href: '/organizations', needsWorkspace: true };
    case 'policies':
      if (orgId && projectId) {
        return {
          href: `/organizations/${orgId}/projects/${projectId}/policies`,
          needsWorkspace: false,
        };
      }
      return { href: '/dashboard', needsWorkspace: true };
    case 'upstreams':
      if (orgId && projectId) {
        return {
          href: `/organizations/${orgId}/projects/${projectId}/upstreams`,
          needsWorkspace: false,
        };
      }
      return { href: '/dashboard', needsWorkspace: true };
    case 'webhooks':
      if (orgId && projectId) {
        return {
          href: `/organizations/${orgId}/projects/${projectId}/webhooks`,
          needsWorkspace: false,
        };
      }
      return { href: '/dashboard', needsWorkspace: true };
    case 'members':
      if (orgId) {
        return {
          href: `/organizations/${orgId}/members`,
          needsWorkspace: false,
        };
      }
      return { href: '/organizations', needsWorkspace: true };
    case 'audit':
      if (orgId) {
        return {
          href: `/organizations/${orgId}/audit`,
          needsWorkspace: false,
        };
      }
      return { href: '/organizations', needsWorkspace: true };
    default:
      return { href: '/dashboard', needsWorkspace: true };
  }
}
