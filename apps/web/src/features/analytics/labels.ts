import type { GatewayEventCategory } from '@rateguard/shared';
import type { useI18n } from '@/i18n/provider';

export function categoryLabel(
  category: string,
  t: ReturnType<typeof useI18n>['t'],
): string {
  const map: Record<GatewayEventCategory, Parameters<typeof t>[0]> = {
    SUCCESS: 'monitoring.categorySuccess',
    CLIENT_AUTH: 'monitoring.categoryClientAuth',
    RATE_LIMITED: 'monitoring.categoryRateLimited',
    UPSTREAM_ERROR: 'monitoring.categoryUpstream',
    GATEWAY_ERROR: 'monitoring.categoryGateway',
  };
  const key = map[category as GatewayEventCategory];
  return key ? t(key) : category;
}

export function formatBucketLabel(iso: string, locale: string) {
  const date = new Date(iso);
  return new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : 'en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
  }).format(date);
}
