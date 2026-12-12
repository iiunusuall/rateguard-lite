import type { AnalyticsRangePreset } from '@/features/analytics/api';

export const WORKSPACE_CONTEXT_KEY = 'rg.workspace.context';

export const WORKSPACE_CONTEXT_CHANGE_EVENT = 'rg.workspace.context.change';

export type WorkspaceContext = {
  orgId?: string;
  projectId?: string;
  range?: AnalyticsRangePreset;
};

export function isRangePreset(
  value: string | null | undefined,
): value is AnalyticsRangePreset {
  return value === '24h' || value === '7d' || value === '30d';
}

export function readWorkspaceContext(): WorkspaceContext {
  if (typeof window === 'undefined') return {};
  try {
    const raw =
      window.localStorage.getItem(WORKSPACE_CONTEXT_KEY) ??
      window.localStorage.getItem('rg.dashboard.context');
    if (!raw) return {};
    const parsed = JSON.parse(raw) as WorkspaceContext;
    return {
      orgId: typeof parsed.orgId === 'string' ? parsed.orgId : undefined,
      projectId:
        typeof parsed.projectId === 'string' ? parsed.projectId : undefined,
      range: isRangePreset(parsed.range) ? parsed.range : undefined,
    };
  } catch {
    return {};
  }
}

export function writeWorkspaceContext(context: WorkspaceContext) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(WORKSPACE_CONTEXT_KEY, JSON.stringify(context));
  // Keep legacy dashboard key in sync for existing sessions.
  window.localStorage.setItem('rg.dashboard.context', JSON.stringify(context));
  window.dispatchEvent(new CustomEvent(WORKSPACE_CONTEXT_CHANGE_EVENT));
}

export const ANALYTICS_SECTIONS = [
  'traffic',
  'activity',
  'performance',
  'endpoints',
  'errors',
  'api-keys',
  'upstreams',
  'quota',
] as const;

export type AnalyticsSection = (typeof ANALYTICS_SECTIONS)[number];

export function analyticsSectionHref(section: AnalyticsSection) {
  return `/monitoring/${section}` as const;
}
