import type { ApiKeyPublic } from '@rateguard/shared';

const DAY_MS = 24 * 60 * 60 * 1000;

export const KEY_LIFETIMES = [7, 30, 90] as const;
export type KeyLifetime = (typeof KEY_LIFETIMES)[number];

export function expirationForLifetime(
  days: KeyLifetime | null,
  now = Date.now(),
): string | undefined {
  return days === null ? undefined : new Date(now + days * DAY_MS).toISOString();
}

export function getKeyLifecycle(
  key: Pick<ApiKeyPublic, 'status' | 'expiresAt'>,
  now: number,
): 'revoked' | 'expired' | 'expiring' | 'active' {
  if (key.status === 'REVOKED') return 'revoked';
  if (!key.expiresAt) return 'active';
  const remaining = Date.parse(key.expiresAt) - now;
  if (remaining <= 0) return 'expired';
  return remaining <= 7 * DAY_MS ? 'expiring' : 'active';
}
