import type { RateLimitWindowSpec } from './rate-limit.types';

export type RedisCounterKeyMode = 'dual-legacy' | 'multi';

/**
 * Dual-window-only enforcement (short+long) uses historical key prefixes.
 * Any additional window forces the multi-window Lua path, which stores ALL
 * counters (including short/long) under the rl:w: namespace.
 */
export function resolveRedisCounterKeyMode(
  windows: RateLimitWindowSpec[],
): RedisCounterKeyMode {
  if (
    windows.length === 2 &&
    windows[0]?.id === 'short' &&
    windows[1]?.id === 'long'
  ) {
    return 'dual-legacy';
  }
  return 'multi';
}

export function epochFloorBucket(
  nowSeconds: number,
  windowSeconds: number,
): number {
  return Math.floor(nowSeconds / windowSeconds);
}

/**
 * Build the Redis counter key for a rate-limit window.
 * Must stay identical between consume() and peek().
 */
export function buildRedisCounterKey(
  window: RateLimitWindowSpec,
  nowSeconds: number,
  mode: RedisCounterKeyMode,
): string {
  const bucket = epochFloorBucket(nowSeconds, window.windowSeconds);
  if (
    mode === 'dual-legacy' &&
    (window.id === 'short' || window.id === 'long')
  ) {
    const apiKeyId = window.subjectKey.replace(/^key:/, '');
    const prefix = window.id === 'short' ? 'rl:s' : 'rl:l';
    return `${prefix}:${apiKeyId}:${window.windowSeconds}:${bucket}`;
  }
  return `rl:w:${window.id}:${window.subjectKey}:${window.windowSeconds}:${bucket}`;
}
