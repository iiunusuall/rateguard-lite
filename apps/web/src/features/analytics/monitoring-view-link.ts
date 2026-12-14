import { isRangePreset } from './workspace-context';

export type MonitoringViewScope = {
  orgId: string;
  projectId: string;
  range: string;
};

export function buildMonitoringViewLink(
  location: { origin: string; pathname: string },
  { orgId, projectId, range }: MonitoringViewScope,
): string | null {
  if (!orgId.trim() || !projectId.trim() || !isRangePreset(range)) return null;

  try {
    const origin = new URL(location.origin);
    if (origin.protocol !== 'https:' && origin.protocol !== 'http:') return null;
    // Set the pathname on the verified origin, not as a relative URL. A
    // pathname starting with "//" must never be treated as another host.
    const link = new URL(origin.origin);
    link.pathname = location.pathname;
    link.search = new URLSearchParams({ orgId, projectId, range }).toString();
    return link.href;
  } catch {
    return null;
  }
}
