import { createHmac } from 'crypto';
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

describe('Batch A security and request correctness (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let infrastructureReady = false;
  let mockServer: Server;
  let mockBaseUrl = '';
  let lastUpstream: {
    body: string;
    contentType?: string;
    signature?: string;
    forwardedFor?: string;
  } = { body: '' };

  const createdUserEmails = new Set<string>();
  const createdApiKeyIds = new Set<string>();
  const createdOrgIds = new Set<string>();
  const bearerTokenHeader = {
    [TOKEN_RESPONSE_HEADER]: TOKEN_RESPONSE_BEARER,
  };

  async function registerAndLogin(
    email: string,
    password: string,
  ): Promise<string> {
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
    return login.body.accessToken as string;
  }

  beforeAll(async () => {
    mockServer = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      req.on('end', () => {
        lastUpstream = {
          body: Buffer.concat(chunks).toString('utf8'),
          contentType:
            typeof req.headers['content-type'] === 'string'
              ? req.headers['content-type']
              : undefined,
          signature:
            typeof req.headers['x-signature'] === 'string'
              ? req.headers['x-signature']
              : undefined,
          forwardedFor:
            typeof req.headers['x-forwarded-for'] === 'string'
              ? req.headers['x-forwarded-for']
              : undefined,
        };
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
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
    await clearAuthRateLimitCounters();
  }, 30000);

  async function clearAuthRateLimitCounters(): Promise<void> {
    try {
      const authKeys = await redis.getClient().keys('rl:auth:*');
      if (authKeys.length > 0) {
        await redis.getClient().del(...authKeys);
      }
    } catch {
      // readiness checks surface Redis outages
    }
  }

  beforeEach(async () => {
    if (infrastructureReady && redis) {
      await clearAuthRateLimitCounters();
    }
  });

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
        await prisma.passwordResetToken.deleteMany({
          where: { user: { email: { in: [...createdUserEmails] } } },
        });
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

  it('keeps management JSON login parsing and rejects unknown emails', async () => {
    expect(infrastructureReady).toBe(true);
    const missing = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email: `missing-${Date.now()}@e2e.rateguard.test`, password: 'password123' });
    expect(missing.status).toBe(401);
    expect(missing.body.message).toBe('Invalid credentials');
  });

  it('forwards urlencoded and signed JSON gateway bodies unchanged', async () => {
    expect(infrastructureReady).toBe(true);

    const email = `batch-a-gw-${Date.now()}@e2e.rateguard.test`;
    const token = await registerAndLogin(email, 'password123');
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
        name: 'Batch A Mock',
        slug: 'batch-a-mock',
        baseUrl: mockBaseUrl,
        connectTimeoutMs: 3000,
      });
    expect([200, 201]).toContain(upstream.status);

    const key = await request(app.getHttpServer())
      .post(`/v1/organizations/${orgId}/projects/${projectId}/api-keys`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'batch-a-key',
        requestsPerMinute: 60,
        requestsPerDay: 1000,
      });
    expect([200, 201]).toContain(key.status);
    createdApiKeyIds.add(key.body.id);
    const rawKey = key.body.rawKey as string;

    const formBody = 'grant_type=client_credentials&scope=read+write';
    const form = await request(app.getHttpServer())
      .post('/v1/gateway/batch-a-mock/token')
      .set('X-API-Key', rawKey)
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .set('X-Forwarded-For', '198.51.100.10')
      .send(formBody);
    expect(form.status).toBe(200);
    expect(lastUpstream.body).toBe(formBody);
    expect(lastUpstream.contentType).toContain(
      'application/x-www-form-urlencoded',
    );
    expect(lastUpstream.forwardedFor).not.toBe('198.51.100.10');

    const signedBody = '{"z":1, "a":2}';
    const signature = createHmac('sha256', 'batch-a-secret')
      .update(signedBody)
      .digest('hex');
    const signed = await request(app.getHttpServer())
      .post('/v1/gateway/batch-a-mock/signed')
      .set('X-API-Key', rawKey)
      .set('Content-Type', 'application/json')
      .set('X-Signature', signature)
      .send(signedBody);
    expect(signed.status).toBe(200);
    expect(lastUpstream.body).toBe(signedBody);
    expect(lastUpstream.contentType).toContain('application/json');
    expect(lastUpstream.signature).toBe(signature);
  });

  it('does not let a revoked logout token invalidate a newer session', async () => {
    expect(infrastructureReady).toBe(true);
    const email = `batch-a-logout-${Date.now()}@e2e.rateguard.test`;
    const password = 'password123';
    const firstToken = await registerAndLogin(email, password);

    const logout = await request(app.getHttpServer())
      .post('/v1/auth/logout')
      .set('Authorization', `Bearer ${firstToken}`);
    expect(logout.status).toBe(200);

    const secondLogin = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set(bearerTokenHeader)
      .send({ email, password });
    expect([200, 201]).toContain(secondLogin.status);
    const secondToken = secondLogin.body.accessToken as string;

    const replay = await request(app.getHttpServer())
      .post('/v1/auth/logout')
      .set('Authorization', `Bearer ${firstToken}`);
    expect(replay.status).toBe(200);

    const me = await request(app.getHttpServer())
      .get('/v1/auth/me')
      .set('Authorization', `Bearer ${secondToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);
  });

  it('allows only one concurrent password reset for the same token', async () => {
    expect(infrastructureReady).toBe(true);
    const email = `batch-a-reset-${Date.now()}@e2e.rateguard.test`;
    const password = 'password123';
    await registerAndLogin(email, password);

    const forgot = await request(app.getHttpServer())
      .post('/v1/auth/forgot-password')
      .send({ email });
    expect(forgot.status).toBe(200);
    const resetToken = forgot.body.resetToken as string;
    expect(resetToken).toEqual(expect.any(String));

    const results = await Promise.all([
      request(app.getHttpServer())
        .post('/v1/auth/reset-password')
        .send({ token: resetToken, password: 'password456' }),
      request(app.getHttpServer())
        .post('/v1/auth/reset-password')
        .send({ token: resetToken, password: 'password789' }),
    ]);

    const successes = results.filter((res) => res.status === 200);
    const failures = results.filter((res) => res.status === 400);
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);

    const loginOld = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email, password });
    expect(loginOld.status).toBe(401);
  });
});
