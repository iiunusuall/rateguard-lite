import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';

describe('RateGuard Lite (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let infrastructureReady = false;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();

    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    infrastructureReady =
      (await prisma.isHealthy()) && (await redis.isHealthy());
  }, 30000);

  afterAll(async () => {
    if (infrastructureReady && prisma) {
      await prisma.apiKeyAuditLog.deleteMany();
      await prisma.apiKey.deleteMany();
      await prisma.user.deleteMany({
        where: { email: { endsWith: '@e2e.rateguard.test' } },
      });
    }
    if (app) {
      await app.close();
    }
  });


  it('GET /v1/health returns service status payload', async () => {
    const response = await request(app.getHttpServer()).get('/v1/health');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      service: 'rateguard-lite',
      checks: {
        postgres: expect.stringMatching(/up|down/),
        redis: expect.stringMatching(/up|down/),
      },
    });
  });

  it('rejects protected route without API key', async () => {
    const response = await request(app.getHttpServer()).get(
      '/v1/protected/ping',
    );
    expect(response.status).toBe(401);
  });

  it('rejects api-keys routes without JWT', async () => {
    const response = await request(app.getHttpServer()).get('/v1/api-keys');
    expect(response.status).toBe(401);
  });

  describe('full flow (requires Postgres + Redis)', () => {
    const email = `user-${Date.now()}@e2e.rateguard.test`;
    const password = 'password123';
    let accessToken = '';
    let rawKey = '';
    let apiKeyId = '';

    it('registers, creates key, enforces rate limit, and reports usage', async () => {
      if (!infrastructureReady) {
        console.warn(
          'Skipping infrastructure e2e flow: Postgres/Redis unavailable',
        );
        return;
      }

      const register = await request(app.getHttpServer())
        .post('/v1/auth/register')
        .send({ email, password });
      expect([200, 201]).toContain(register.status);
      accessToken = register.body.accessToken;
      expect(accessToken).toBeDefined();

      const duplicate = await request(app.getHttpServer())
        .post('/v1/auth/register')
        .send({ email, password });
      expect(duplicate.status).toBe(409);

      const login = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ email, password });
      expect([200, 201]).toContain(login.status);
      accessToken = login.body.accessToken;

      const created = await request(app.getHttpServer())
        .post('/v1/api-keys')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          name: 'e2e-key',
          requestsPerMinute: 2,
          requestsPerDay: 100,
        });
      expect([200, 201]).toContain(created.status);
      rawKey = created.body.rawKey;
      apiKeyId = created.body.id;
      expect(rawKey).toMatch(/^rg_live_/);
      expect(created.body.keyHash).toBeUndefined();

      const first = await request(app.getHttpServer())
        .get('/v1/protected/ping')
        .set('X-API-Key', rawKey);
      expect(first.status).toBe(200);
      expect(first.headers['x-ratelimit-limit-minute']).toBe('2');

      const second = await request(app.getHttpServer())
        .get('/v1/protected/ping')
        .set('X-API-Key', rawKey);
      expect(second.status).toBe(200);

      const limited = await request(app.getHttpServer())
        .get('/v1/protected/ping')
        .set('X-API-Key', rawKey);
      expect(limited.status).toBe(429);
      expect(limited.headers['retry-after']).toBeDefined();

      const usage = await request(app.getHttpServer())
        .get(`/v1/api-keys/${apiKeyId}/usage`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect(usage.status).toBe(200);
      expect(usage.body.current.minuteUsed).toBeGreaterThanOrEqual(2);

      const rotated = await request(app.getHttpServer())
        .post(`/v1/api-keys/${apiKeyId}/rotate`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect([200, 201]).toContain(rotated.status);
      const newRawKey = rotated.body.rawKey as string;
      expect(newRawKey).not.toBe(rawKey);

      const oldRejected = await request(app.getHttpServer())
        .get('/v1/protected/ping')
        .set('X-API-Key', rawKey);
      expect(oldRejected.status).toBe(401);

      const revoked = await request(app.getHttpServer())
        .post(`/v1/api-keys/${apiKeyId}/revoke`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect([200, 201]).toContain(revoked.status);

      const revokedRejected = await request(app.getHttpServer())
        .get('/v1/protected/ping')
        .set('X-API-Key', newRawKey);
      expect(revokedRejected.status).toBe(401);
    });

    it('enforces concurrent fixed-window limit without overshoot', async () => {
      if (!infrastructureReady) {
        console.warn(
          'Skipping concurrency e2e: Postgres/Redis unavailable',
        );
        return;
      }

      const concurrentEmail = `concurrent-${Date.now()}@e2e.rateguard.test`;
      const register = await request(app.getHttpServer())
        .post('/v1/auth/register')
        .send({ email: concurrentEmail, password: 'password123' });
      const token = register.body.accessToken as string;

      const created = await request(app.getHttpServer())
        .post('/v1/api-keys')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'concurrent-key',
          requestsPerMinute: 3,
          requestsPerDay: 1000,
        });
      const key = created.body.rawKey as string;
      const limit = 3;

      const responses = await Promise.all(
        Array.from({ length: 12 }, () =>
          request(app.getHttpServer())
            .get('/v1/protected/ping')
            .set('X-API-Key', key),
        ),
      );

      const success = responses.filter((r) => r.status === 200).length;
      const limited = responses.filter((r) => r.status === 429).length;

      expect(success).toBe(limit);
      expect(limited).toBe(12 - limit);
    });
  });
});

