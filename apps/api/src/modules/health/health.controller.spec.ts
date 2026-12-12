import { RATEGUARD_SERVICE_NAME } from '@rateguard/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { HealthController } from './health.controller';

describe('GET /v1/health', () => {
  it('keeps the public payload limited to dependency up/down', async () => {
    const controller = new HealthController(
      { isHealthy: jest.fn().mockResolvedValue(true) } as unknown as PrismaService,
      { isHealthy: jest.fn().mockResolvedValue(false) } as unknown as RedisService,
    );
    const body = await controller.check();
    expect(Object.keys(body).sort()).toEqual([
      'checks',
      'service',
      'status',
      'timestamp',
    ]);
    expect(body.service).toBe(RATEGUARD_SERVICE_NAME);
    expect(body.status).toBe('degraded');
    expect(body.checks).toEqual({ postgres: 'up', redis: 'down' });
    expect(body).not.toHaveProperty('encryptionKeyConfigured');
    expect(body).not.toHaveProperty('migrations');
    expect(JSON.stringify(body)).not.toMatch(/postgres(?:ql)?:\/\//i);
  });
});
