import type { RateLimitWindowUsage } from '@rateguard/shared';
import type {
  ProjectUsageOverview,
  ProjectUsageOverviewItem,
  UsageWindowState,
} from './types';

const ADVANCED_WINDOW_IDS = new Set(['burst', 'quota']);

/** Masked prefix only — never return a full key material string. */
export function maskApiKeyPrefix(keyPrefix: string | null | undefined): string {
  if (!keyPrefix || typeof keyPrefix !== 'string') return '—';
  const trimmed = keyPrefix.trim();
  if (!trimmed) return '—';
  // Guard against accidental full-key leakage in prefix field.
  if (trimmed.length > 24) return `${trimmed.slice(0, 12)}…`;
  return `${trimmed}…`;
}

export function containsRawApiKeyMaterial(value: string | null | undefined): boolean {
  if (!value) return false;
  // Typical raw keys are long opaque tokens; prefixes are short.
  return value.length > 40 && !value.includes('…');
}

export function visibleWindowsForSchema(
  windows: RateLimitWindowUsage[] | null | undefined,
  advancedSchemaReady: boolean,
): RateLimitWindowUsage[] {
  const list = Array.isArray(windows) ? windows : [];
  if (advancedSchemaReady) return list;
  return list.filter(
    (window) =>
      !ADVANCED_WINDOW_IDS.has(window.id) &&
      !window.id.startsWith('extra') &&
      !window.id.startsWith('rule'),
  );
}

export function windowDisplayNameId(windowId: string): string {
  switch (windowId) {
    case 'short':
      return 'quota.windowShort';
    case 'long':
      return 'quota.windowLong';
    case 'burst':
      return 'quota.windowBurst';
    case 'quota':
      return 'quota.windowQuota';
    default:
      if (windowId.startsWith('extra') || windowId.startsWith('rule')) {
        return 'quota.windowExtra';
      }
      return 'quota.windowOther';
  }
}

export function usageStateTone(
  state: UsageWindowState | null | undefined,
): 'neutral' | 'success' | 'warning' | 'danger' {
  switch (state) {
    case 'approaching':
      return 'warning';
    case 'critical':
    case 'exceeded':
      return 'danger';
    case 'normal':
      return 'success';
    default:
      return 'neutral';
  }
}

export function usageProgressPercent(
  used: number | null | undefined,
  limit: number | null | undefined,
): number | null {
  if (typeof used !== 'number' || typeof limit !== 'number') return null;
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((used / limit) * 1000) / 10));
}

export function formatDurationSeconds(
  seconds: number | null | undefined,
  labels: {
    unavailable: string;
    seconds: (n: number) => string;
    minutes: (n: number) => string;
    hours: (n: number) => string;
    days: (n: number) => string;
  },
): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return labels.unavailable;
  }
  if (seconds < 60) return labels.seconds(Math.round(seconds));
  if (seconds < 3600) return labels.minutes(Math.round(seconds / 60));
  if (seconds < 86400) return labels.hours(Math.round(seconds / 3600));
  return labels.days(Math.round(seconds / 86400));
}

export function resetCountdownLabel(
  resetSeconds: number | null | undefined,
  labels: {
    unavailable: string;
    now: string;
    inSeconds: (n: number) => string;
    inMinutes: (n: number) => string;
    inHours: (n: number) => string;
  },
): string {
  if (typeof resetSeconds !== 'number' || !Number.isFinite(resetSeconds)) {
    return labels.unavailable;
  }
  if (resetSeconds <= 0) return labels.now;
  if (resetSeconds < 60) return labels.inSeconds(Math.ceil(resetSeconds));
  if (resetSeconds < 3600) return labels.inMinutes(Math.ceil(resetSeconds / 60));
  return labels.inHours(Math.ceil(resetSeconds / 3600));
}

export type OverviewMetricKind =
  | 'eligibleKeys'
  | 'activeKeys'
  | 'keysWithPolicy'
  | 'approaching'
  | 'atOrAbove'
  | 'configuredQuota';

export type OverviewMetricView = {
  kind: OverviewMetricKind;
  value: number | null;
  scope: 'project' | 'page' | 'unavailable';
  show: boolean;
};

/** Build honest metric cards from the overview payload. */
export function buildOverviewMetrics(
  overview: ProjectUsageOverview | null | undefined,
): OverviewMetricView[] {
  if (!overview) return [];

  const scope = overview.summary?.summaryScope ?? 'unavailable';
  const approaching =
    scope === 'page' ? overview.summary.keysApproaching : null;
  const critical = scope === 'page' ? overview.summary.keysCritical : null;
  const exceeded = scope === 'page' ? overview.summary.keysExceeded : null;
  const atOrAbove =
    typeof critical === 'number' && typeof exceeded === 'number'
      ? critical + exceeded
      : null;

  const metrics: OverviewMetricView[] = [
    {
      kind: 'eligibleKeys',
      value: overview.totalKeys,
      scope: 'project',
      show: true,
    },
    {
      kind: 'activeKeys',
      value: overview.summary.activeKeys,
      scope: 'project',
      show: true,
    },
    {
      kind: 'keysWithPolicy',
      value: overview.summary.keysWithBoundPolicy,
      scope: 'project',
      show: true,
    },
    {
      kind: 'approaching',
      value: approaching,
      scope: scope === 'page' ? 'page' : 'unavailable',
      show: true,
    },
    {
      kind: 'atOrAbove',
      value: atOrAbove,
      scope: scope === 'page' ? 'page' : 'unavailable',
      show: true,
    },
  ];

  if (
    overview.redisAvailable &&
    scope === 'page' &&
    typeof overview.summary.totalConfiguredQuota === 'number'
  ) {
    metrics.push({
      kind: 'configuredQuota',
      value: overview.summary.totalConfiguredQuota,
      scope: 'page',
      show: true,
    });
  }

  return metrics;
}

export function classifyEmptyOverview(
  overview: ProjectUsageOverview | null | undefined,
):
  | 'loading'
  | 'redis_unavailable'
  | 'no_keys'
  | 'no_live_rows'
  | 'ready' {
  if (!overview) return 'loading';
  if (!overview.redisAvailable) return 'redis_unavailable';
  if (overview.totalKeys === 0) return 'no_keys';
  if (overview.items.length === 0) return 'no_live_rows';
  return 'ready';
}

export function itemHasQuota(
  item: ProjectUsageOverviewItem | null | undefined,
): boolean {
  return typeof item?.quotaLimit === 'number' && item.quotaLimit > 0;
}

export function policySourceLabelKey(
  source: string | null | undefined,
): string {
  switch (source) {
    case 'api_key_policy':
      return 'quota.policySourceKey';
    case 'project_default':
      return 'quota.policySourceProject';
    case 'legacy':
      return 'quota.policySourceLegacy';
    default:
      return 'quota.policySourceNone';
  }
}
