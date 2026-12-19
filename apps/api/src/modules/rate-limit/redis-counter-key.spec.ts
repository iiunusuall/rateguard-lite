import {
  buildLegacyMultiWindowCounterKey,
  buildRedisCounterKey,
  epochFloorBucket,
  resolveRedisCounterKeyMode,
} from './redis-counter-key';
import type { RateLimitWindowSpec } from './rate-limit.types';

describe('redis-counter-key', () => {
  const short: RateLimitWindowSpec = {
    id: 'short',
    limit: 10,
    windowSeconds: 60,
    subjectKey: 'key:key-1',
  };
  const long: RateLimitWindowSpec = {
    id: 'long',
    limit: 100,
    windowSeconds: 3600,
    subjectKey: 'key:key-1',
  };
  const quota: RateLimitWindowSpec = {
    id: 'quota',
    limit: 1000,
    windowSeconds: 86400,
    subjectKey: 'key:key-1',
  };

  it('uses dual-legacy mode only for exact short+long pairs', () => {
    expect(resolveRedisCounterKeyMode([short, long])).toBe('dual-legacy');
    expect(resolveRedisCounterKeyMode([short, long, quota])).toBe('multi');
  });

  it('builds dual-legacy short/long keys with historical prefixes', () => {
    const now = 1_700_000_060;
    expect(buildRedisCounterKey(short, now, 'dual-legacy')).toBe(
      `rl:s:key-1:60:${epochFloorBucket(now, 60)}`,
    );
    expect(buildRedisCounterKey(long, now, 'dual-legacy')).toBe(
      `rl:l:key-1:3600:${epochFloorBucket(now, 3600)}`,
    );
  });

  it('keeps short/long keys stable when extra windows force multi mode', () => {
    const now = 1_700_000_060;
    expect(buildRedisCounterKey(short, now, 'multi')).toBe(
      buildRedisCounterKey(short, now, 'dual-legacy'),
    );
    expect(buildRedisCounterKey(long, now, 'multi')).toBe(
      buildRedisCounterKey(long, now, 'dual-legacy'),
    );
    expect(buildRedisCounterKey(quota, now, 'multi')).toBe(
      `rl:w:quota:key:key-1:86400:${epochFloorBucket(now, 86400)}`,
    );
    expect(buildLegacyMultiWindowCounterKey(short, now)).toBe(
      `rl:w:short:key:key-1:60:${epochFloorBucket(now, 60)}`,
    );
  });
});
