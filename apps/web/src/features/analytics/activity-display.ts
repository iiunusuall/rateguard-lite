import type { AnalyticsActivityItem } from '@rateguard/shared';

/**
 * Display label for an activity row's API key.
 * Uses name and short keyPrefix only — never raw secrets or hashes.
 */
export function formatActivityApiKeyLabel(
  apiKey: AnalyticsActivityItem['apiKey'],
): string {
  if (!apiKey) return '—';
  const prefix = apiKey.keyPrefix?.trim();
  if (prefix) {
    return `${apiKey.name} (${prefix}…)`;
  }
  return apiKey.name || '—';
}

/**
 * Display label for an activity row's upstream destination.
 */
export function formatActivityUpstreamLabel(
  item: Pick<AnalyticsActivityItem, 'upstream' | 'upstreamSlug'>,
): string {
  return item.upstream?.name ?? item.upstream?.slug ?? item.upstreamSlug ?? '—';
}
