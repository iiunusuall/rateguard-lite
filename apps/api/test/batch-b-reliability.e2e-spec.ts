import { createServer, type Server } from 'http';
import { AddressInfo } from 'net';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import {
  TOKEN_RESPONSE_BEARER,
  TOKEN_RESPONSE_HEADER,
} from '../src/common/auth/session-cookie';
import { configureHttpBodyParsers } from '../src/config/http-body-parsers';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';
import { GENERIC_REGISTER_MESSAGE } from '../src/modules/auth/auth.service';

describe('Batch B gateway quota reliability (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let infrastructureReady = false;
  let mockServer: Server;
  let mockBaseUrl = '';

  const createdUserEmails = new Set<string>();
  const createdApiKeyIds = new Set<string>();
  const createdOrgIds = new Set<string>();
  const bearerTokenHeader = {
    [TOKEN_RESPONSE_HEADER]: TOKEN_RESPONSE_BEARER,
  };

  beforeAll(async () => {
    mockServer = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => {
      mockServer.listen(0, '127.0.0.1', () => resolve());
    });
    mockBaseUrl = `http://127.0.0.1:${(mockServer.address() as AddressInfo).port}`;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication({ bodyParser: false });
    app.use(cookieParser());
    configureHttpBodyParsers(app, 1024 * 1024);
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
      if (createdApiKeyIds.size > 0) {
        await prisma.apiKey.deleteMany({
          where: { id: { in: [...createdApiKeyIds] } },
        });
      }
      if (createdUserEmails.size > 0) {
        const users = await prisma.user.findMany({
          where: { email: { in: [...createdUserEmails] } },
          include: { memberships: true },
        });
        for (const user of users) {
          for (const membership of user.memberships) {
            createdOrgIds.add(membership.organizationId);
          }
        }
        await prisma.user.deleteMany({
          where: { email: { in: [...createdUserEmails] } },
        });
      }
      if (createdOrgIds.size > 0) {
        await prisma.organization.deleteMany({
          where: {
            id: { in: [...createdOrgIds] },
            memberships: { none: {} },
          },
        });
      }
    }
    if (app) {
      await app.close();
    }
    await new Promise<void>((resolve, reject) => {
      mockServer.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('does not consume API-key quota for inactive or missing upstreams', async () => {
    expect(infrastructureReady).toBe(true);

    const email = `batch-b-${Date.now()}@e2e.rateguard.test`;
    const password = 'password123';
    const registered = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email, password });
    expect([200, 201]).toContain(registered.status);
    expect(registered.body).toEqual({ message: GENERIC_REGISTER_MESSAGE });
    createdUserEmails.add(email);

    const login = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set(bearerTokenHeader)
      .send({ email, password });
    expect([200, 201]).toContain(login.status);
    const token = login.body.accessToken as string;

    const orgs = await request(app.getHttpServer())
      .get('/v1/organizations')
      .set('Authorization', `Bearer ${token}`);
    const orgId = orgs.body[0].id as string;
    createdOrgIds.add(orgId);
    const projectId = (
      await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/projects`)
        .set('Authorization', `Bearer ${token}`)
    ).body[0].id as string;

    const upstream = await request(app.getHttpServer())
      .post(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Batch B Mock',
        slug: 'batch-b-mock',
        baseUrl: mockBaseUrl,
        connectTimeoutMs: 3000,
      });
    expect([200, 201]).toContain(upstream.status);

    const key = await request(app.getHttpServer())
      .post(`/v1/organizations/${orgId}/projects/${projectId}/api-keys`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'batch-b-key',
        requestsPerMinute: 60,
        requestsPerDay: 1000,
      });
    expect([200, 201]).toContain(key.status);
    createdApiKeyIds.add(key.body.id);
    const rawKey = key.body.rawKey as string;
    const apiKeyId = key.body.id as string;

    const usageBefore = await request(app.getHttpServer())
      .get(`/v1/api-keys/${apiKeyId}/usage`)
      .set('Authorization', `Bearer ${token}`);
    expect(usageBefore.status).toBe(200);
    expect(usageBefore.body.current.minuteUsed).toBe(0);

    const missing = await request(app.getHttpServer())
      .get('/v1/gateway/does-not-exist/probe')
      .set('X-API-Key', rawKey);
    expect(missing.status).toBe(404);

    await request(app.getHttpServer())
      .post(
        `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${upstream.body.id}/deactivate`,
      )
      .set('Authorization', `Bearer ${token}`);

    const inactive = await request(app.getHttpServer())
      .get('/v1/gateway/batch-b-mock/probe')
      .set('X-API-Key', rawKey);
    expect(inactive.status).toBe(404);

    const usageAfterMisses = await request(app.getHttpServer())
      .get(`/v1/api-keys/${apiKeyId}/usage`)
      .set('Authorization', `Bearer ${token}`);
    expect(usageAfterMisses.status).toBe(200);
    expect(usageAfterMisses.body.current.minuteUsed).toBe(0);

    await request(app.getHttpServer())
      .post(
        `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${upstream.body.id}/activate`,
      )
      .set('Authorization', `Bearer ${token}`);

    const allowed = await request(app.getHttpServer())
      .get('/v1/gateway/batch-b-mock/ok')
      .set('X-API-Key', rawKey);
    expect(allowed.status).toBe(200);

    const usageAfterHit = await request(app.getHttpServer())
      .get(`/v1/api-keys/${apiKeyId}/usage`)
      .set('Authorization', `Bearer ${token}`);
    expect(usageAfterHit.status).toBe(200);
    expect(usageAfterHit.body.current.minuteUsed).toBe(1);
  });
});
