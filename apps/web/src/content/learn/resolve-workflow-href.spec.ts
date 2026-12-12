import { beforeEach, describe, expect, it, vi } from 'vitest';

const readWorkspaceContext = vi.fn();

vi.mock('@/features/analytics/workspace-context', () => ({
  readWorkspaceContext: () => readWorkspaceContext(),
}));

describe('resolveLearnWorkflowHref', () => {
  beforeEach(() => {
    readWorkspaceContext.mockReset();
  });

  it('passes through literal paths', async () => {
    const { resolveLearnWorkflowHref } = await import('./resolve-workflow-href');
    expect(resolveLearnWorkflowHref('/monitoring/health')).toEqual({
      href: '/monitoring/health',
      needsWorkspace: false,
    });
  });

  it('resolves project tools when workspace is set', async () => {
    readWorkspaceContext.mockReturnValue({
      orgId: 'org-1',
      projectId: 'proj-1',
    });
    const { resolveLearnWorkflowHref } = await import('./resolve-workflow-href');
    expect(resolveLearnWorkflowHref('workspace:policies')).toEqual({
      href: '/organizations/org-1/projects/proj-1/policies',
      needsWorkspace: false,
    });
    expect(resolveLearnWorkflowHref('workspace:webhooks').href).toContain(
      '/webhooks',
    );
  });

  it('falls back with guidance when project context is missing', async () => {
    readWorkspaceContext.mockReturnValue({});
    const { resolveLearnWorkflowHref } = await import('./resolve-workflow-href');
    expect(resolveLearnWorkflowHref('workspace:policies')).toEqual({
      href: '/dashboard',
      needsWorkspace: true,
    });
    expect(resolveLearnWorkflowHref('workspace:members')).toEqual({
      href: '/organizations',
      needsWorkspace: true,
    });
  });

  it('resolves members/audit with org only', async () => {
    readWorkspaceContext.mockReturnValue({ orgId: 'org-1' });
    const { resolveLearnWorkflowHref } = await import('./resolve-workflow-href');
    expect(resolveLearnWorkflowHref('workspace:audit')).toEqual({
      href: '/organizations/org-1/audit',
      needsWorkspace: false,
    });
  });
});
