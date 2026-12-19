import { ConfigService } from '@nestjs/config';
import { loadRootEnv } from '../config/load-root-env';
import { RedisService } from './redis.service';

loadRootEnv();

describe('RedisService.incrWithTtl', () => {
  let redis: RedisService;
  const keys: string[] = [];

  beforeAll(async () => {
    redis = new RedisService({
      get: (key: string) =>
        key === 'redisUrl'
          ? process.env.REDIS_URL ?? 'redis://localhost:6379'
          : undefined,
    } as unknown as ConfigService);
    redis.onModuleInit();
    await expect(redis.isHealthy()).resolves.toBe(true);
  });

  afterEach(async () => {
    if (keys.length === 0) {
      return;
    }
    await redis.getClient().del(...keys);
    keys.length = 0;
  });

  afterAll(async () => {
    await redis.onModuleDestroy();
  });

  function trackedKey(suffix: string): string {
    const key = `test:incr-ttl:${Date.now()}:${suffix}:${Math.random()
      .toString(16)
      .slice(2)}`;
    keys.push(key);
    return key;
  }

  it('sets TTL on the first increment', async () => {
    const key = trackedKey('first');
    await expect(redis.incrWithTtl(key, 30)).resolves.toBe(1);
    const ttl = await redis.ttl(key);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(30);
  });

  it('increments subsequent counts without refreshing TTL', async () => {
    const key = trackedKey('second');
    await expect(redis.incrWithTtl(key, 40)).resolves.toBe(1);
    const firstTtl = await redis.ttl(key);
    await expect(redis.incrWithTtl(key, 5)).resolves.toBe(2);
    const secondTtl = await redis.ttl(key);
    expect(secondTtl).toBeGreaterThan(0);
    expect(secondTtl).toBeLessThanOrEqual(firstTtl);
    expect(secondTtl).toBeGreaterThan(5);
  });
});
