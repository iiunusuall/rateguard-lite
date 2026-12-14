import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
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

describe('GET /v1/health/ready', () => {
  let app: INestApplication;
  const postgresHealth = jest.fn();
  const redisHealth = jest.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        { provide: PrismaService, useValue: { isHealthy: postgresHealth } },
        { provide: RedisService, useValue: { isHealthy: redisHealth } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('returns uncached HTTP 200 when both dependencies are healthy', async () => {
    postgresHealth.mockResolvedValue(true);
    redisHealth.mockResolvedValue(true);
    await request(app.getHttpServer())
      .get('/v1/health/ready')
      .expect(200)
      .expect('Cache-Control', 'no-store')
      .expect({ status: 'ready' });
  });

  it.each([
    [true, false],
    [false, true],
    [false, false],
  ])('returns HTTP 503 (Postgres: %s, Redis: %s)', async (postgres, redis) => {
    postgresHealth.mockResolvedValue(postgres);
    redisHealth.mockResolvedValue(redis);
    await request(app.getHttpServer()).get('/v1/health/ready').expect(503);
    const summary = await request(app.getHttpServer()).get('/v1/health').expect(200);
    expect(summary.body.status).toBe('degraded');
  });
});
