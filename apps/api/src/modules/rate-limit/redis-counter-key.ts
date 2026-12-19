import type { RateLimitWindowSpec } from './rate-limit.types';

export type RedisCounterKeyMode = 'dual-legacy' | 'multi';

/**
 * Dual-window-only enforcement (short+long) uses the historical Lua path.
 * Extra windows switch consume() to MULTI_WINDOW_LUA, but short/long keys
 * stay on the historical prefixes so counters are not reset.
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

export function isShortOrLongWindow(window: RateLimitWindowSpec): boolean {
  return window.id === 'short' || window.id === 'long';
}

/**
 * Historical multi-window keys used when extra windows were enabled.
 * Short/long counters may still live here until compatibility adoption runs.
 */
export function buildLegacyMultiWindowCounterKey(
  window: RateLimitWindowSpec,
  nowSeconds: number,
): string | null {
  if (!isShortOrLongWindow(window)) {
    return null;
  }
  const bucket = epochFloorBucket(nowSeconds, window.windowSeconds);
  return `rl:w:${window.id}:${window.subjectKey}:${window.windowSeconds}:${bucket}`;
}

/**
 * Build the Redis counter key for a rate-limit window.
 * Must stay identical between consume() and peek().
 *
 * Short and long windows always use rl:s: / rl:l:, including when extra
 * windows are present. Other windows use rl:w:.
 */
export function buildRedisCounterKey(
  window: RateLimitWindowSpec,
  nowSeconds: number,
  _mode?: RedisCounterKeyMode,
): string {
  const bucket = epochFloorBucket(nowSeconds, window.windowSeconds);
  if (isShortOrLongWindow(window)) {
    const apiKeyId = window.subjectKey.replace(/^key:/, '');
    const prefix = window.id === 'short' ? 'rl:s' : 'rl:l';
    return `${prefix}:${apiKeyId}:${window.windowSeconds}:${bucket}`;
  }
  return `rl:w:${window.id}:${window.subjectKey}:${window.windowSeconds}:${bucket}`;
}
