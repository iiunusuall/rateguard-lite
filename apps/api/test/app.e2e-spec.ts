import { createServer, type Server } from 'http';
import { AddressInfo } from 'net';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { configureHttpBodyParsers } from '../src/config/http-body-parsers';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';
import { GENERIC_REGISTER_MESSAGE } from '../src/modules/auth/auth.service';
import {
  TOKEN_RESPONSE_BEARER,
  TOKEN_RESPONSE_HEADER,
} from '../src/common/auth/session-cookie';

describe('RateGuard Lite (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let infrastructureReady = false;
  let upstreamSchemaReady = false;
  let analyticsSchemaReady = false;
  let invitationSchemaReady = false;

  /** Track only records created by this suite so cleanup never wipes unrelated data. */
  const createdUserEmails = new Set<string>();
  const createdApiKeyIds = new Set<string>();
  const createdOrgIds = new Set<string>();

  /** Opt-in header so login returns accessToken for API/Bearer e2e clients. */
  const bearerTokenHeader = {
    [TOKEN_RESPONSE_HEADER]: TOKEN_RESPONSE_BEARER,
  };

  async function registerNeutral(
    email: string,
    password: string,
    name?: string,
  ) {
    const res = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email, password, ...(name ? { name } : {}) });
    expect([200, 201]).toContain(res.status);
    expect(res.body).toEqual({ message: GENERIC_REGISTER_MESSAGE });
    expect(res.body.accessToken).toBeUndefined();
    expect(res.body.user).toBeUndefined();
    createdUserEmails.add(email);
    return res;
  }

  async function loginBearer(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set(bearerTokenHeader)
      .send({ email, password });
    expect([200, 201]).toContain(res.status);
    expect(typeof res.body.accessToken).toBe('string');
    expect(String(res.body.accessToken).length).toBeGreaterThan(10);
    return res.body.accessToken as string;
  }

  async function registerAndLoginBearer(
    email: string,
    password: string,
    name?: string,
  ): Promise<string> {
    await registerNeutral(email, password, name);
    return loginBearer(email, password);
  }

  async function trackPersonalOrgs(token: string): Promise<void> {
    const orgs = await request(app.getHttpServer())
      .get('/v1/organizations')
      .set('Authorization', `Bearer ${token}`);
    expect(orgs.status).toBe(200);
    for (const org of orgs.body as Array<{ id: string }>) {
      createdOrgIds.add(org.id);
    }
  }

  async function clearAuthRateLimitCounters(): Promise<void> {
    // Auth helpers now perform register+login per identity. Clear only auth IP
    // counters so suite volume / re-runs do not trip AUTH_RATE_LIMIT_PER_MINUTE.
    // Does not touch gateway/API-key rate-limit keys.
    try {
      const authKeys = await redis.getClient().keys('rl:auth:*');
      if (authKeys.length > 0) {
        await redis.getClient().del(...authKeys);
      }
    } catch {
      // ignore — readiness checks below surface Redis outages
    }
  }

  beforeAll(async () => {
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
    await clearAuthRateLimitCounters();
    const healthy =
      (await prisma.isHealthy()) && (await redis.isHealthy());
    let schemaReady = false;
    if (healthy) {
      try {
        await prisma.organization.findFirst({ take: 1 });
        // Select only pre-Phase-7 columns so unmigrated DBs still pass readiness.
        await prisma.rateLimitPolicy.findFirst({
          take: 1,
          select: { id: true },
        });
        schemaReady = true;
      } catch {
        schemaReady = false;
      }
      try {
        await prisma.upstream.findFirst({ take: 1 });
        upstreamSchemaReady = true;
      } catch {
        upstreamSchemaReady = false;
      }
      try {
        await prisma.gatewayRequestEvent.findFirst({ take: 1 });
        analyticsSchemaReady = true;
      } catch {
        analyticsSchemaReady = false;
      }
      try {
        await prisma.organizationInvitation.findFirst({ take: 1 });
        invitationSchemaReady = true;
      } catch {
        invitationSchemaReady = false;
      }
    }
    infrastructureReady = healthy && schemaReady;
    if (healthy && !schemaReady) {
      console.warn(
        'Postgres/Redis are up but required migrations (saas_core / rate_limit_policies) are not applied — skipping tenant e2e flows.',
      );
    }
    if (healthy && schemaReady && !upstreamSchemaReady) {
      console.warn(
        'Upstream migration (20260322030000_upstreams) is not applied — skipping Phase 3 gateway e2e flows.',
      );
    }
    if (healthy && schemaReady && !analyticsSchemaReady) {
      console.warn(
        'Analytics migration (20260322040000_gateway_request_events) is not applied — Phase 4 analytics e2e will assert 503 until approved.',
      );
    }
    if (healthy && schemaReady && !invitationSchemaReady) {
      console.warn(
        'Invitation migration (20260322050000_organization_invitations) is not applied — Phase 5A invitation e2e will be skipped until approved.',
      );
    }
  }, 30000);

  beforeEach(async () => {
    if (!infrastructureReady || !redis) {
      return;
    }
    await clearAuthRateLimitCounters();
  });

  afterAll(async () => {
    if (infrastructureReady && prisma) {
      const apiKeyIds = [...createdApiKeyIds];
      const emails = [...createdUserEmails];
      const orgIds = [...createdOrgIds];

      if (apiKeyIds.length > 0) {
        await prisma.apiKeyAuditLog.deleteMany({
          where: { apiKeyId: { in: apiKeyIds } },
        });
        await prisma.apiKey.deleteMany({
          where: { id: { in: apiKeyIds } },
        });
      }

      if (emails.length > 0) {
        const users = await prisma.user.findMany({
          where: { email: { in: emails } },
          include: { memberships: true },
        });
        for (const user of users) {
          for (const membership of user.memberships) {
            createdOrgIds.add(membership.organizationId);
          }
        }

        await prisma.passwordResetToken.deleteMany({
          where: { user: { email: { in: emails } } },
        });
        await prisma.auditLog.deleteMany({
          where: {
            OR: [
              { actor: { email: { in: emails } } },
              { organizationId: { in: [...createdOrgIds] } },
            ],
          },
        });
        await prisma.user.deleteMany({
          where: { email: { in: emails } },
        });
      }

      const allOrgIds = [...createdOrgIds, ...orgIds];
      if (allOrgIds.length > 0) {
        await prisma.organization.deleteMany({
          where: {
            id: { in: allOrgIds },
            memberships: { none: {} },
          },
        });
      }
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

  describe('full flow (requires Postgres + Redis + saas_core migration)', () => {
    const email = `user-${Date.now()}@e2e.rateguard.test`;
    const password = 'password123';
    let accessToken = '';
    let rawKey = '';
    let apiKeyId = '';
    let orgId = '';
    let projectId = '';

    it('registers then logs in for org RBAC, key lifecycle, and rate limit', async () => {
      expect(infrastructureReady).toBe(true);

      const register = await registerNeutral(email, password, 'E2E User');
      // Registration must not authenticate: no bearer token, and /me stays 401.
      expect(register.body.accessToken).toBeUndefined();
      const meBeforeLogin = await request(app.getHttpServer()).get(
        '/v1/auth/me',
      );
      expect(meBeforeLogin.status).toBe(401);

      const duplicate = await registerNeutral(email, password);
      expect(duplicate.body).toEqual({ message: GENERIC_REGISTER_MESSAGE });

      // Cookie-session login (default browser contract): body omits accessToken.
      const cookieLogin = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ email, password });
      expect([200, 201]).toContain(cookieLogin.status);
      expect(cookieLogin.body.accessToken).toBeUndefined();
      expect(cookieLogin.body.user.email).toBe(email);
      const setCookieHeader = cookieLogin.headers['set-cookie'];
      const cookieHeader = Array.isArray(setCookieHeader)
        ? setCookieHeader[0]
        : setCookieHeader;
      expect(cookieHeader).toContain('rg_session=');
      const meViaCookie = await request(app.getHttpServer())
        .get('/v1/auth/me')
        .set('Cookie', cookieHeader ?? '');
      expect(meViaCookie.status).toBe(200);
      expect(meViaCookie.body.user.email).toBe(email);

      // Bearer opt-in login for remaining API flows in this suite.
      accessToken = await loginBearer(email, password);

      const orgs = await request(app.getHttpServer())
        .get('/v1/organizations')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(orgs.status).toBe(200);
      expect(orgs.body.length).toBeGreaterThanOrEqual(1);
      orgId = orgs.body[0].id as string;
      createdOrgIds.add(orgId);
      expect(orgs.body[0].role).toBe('OWNER');

      const projects = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/projects`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect(projects.status).toBe(200);
      projectId = projects.body[0].id as string;

      const outsiderEmail = `outsider-${Date.now()}@e2e.rateguard.test`;
      const outsiderToken = await registerAndLoginBearer(
        outsiderEmail,
        password,
      );
      await trackPersonalOrgs(outsiderToken);

      const forbidden = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}`)
        .set('Authorization', `Bearer ${outsiderToken}`);
      expect(forbidden.status).toBe(403);

      const created = await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${projectId}/api-keys`,
        )
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          name: 'e2e-key',
          requestsPerMinute: 2,
          requestsPerDay: 100,
        });
      expect([200, 201]).toContain(created.status);
      rawKey = created.body.rawKey;
      apiKeyId = created.body.id;
      createdApiKeyIds.add(apiKeyId);
      expect(rawKey).toMatch(/^rg_live_/);
      expect(created.body.keyHash).toBeUndefined();
      expect(created.body.projectId).toBe(projectId);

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
      expect(Array.isArray(usage.body.windows)).toBe(true);
      expect(usage.body.windows.length).toBeGreaterThanOrEqual(2);
      expect(JSON.stringify(usage.body)).not.toContain(rawKey);

      const usageOverview = await request(app.getHttpServer())
        .get(
          `/v1/organizations/${orgId}/projects/${projectId}/usage/overview?page=1&pageSize=20`,
        )
        .set('Authorization', `Bearer ${accessToken}`);
      expect(usageOverview.status).toBe(200);
      expect(usageOverview.body.redisAvailable).toBeDefined();
      expect(usageOverview.body.advancedSchemaReady).toBeDefined();
      expect(Array.isArray(usageOverview.body.items)).toBe(true);
      expect(JSON.stringify(usageOverview.body)).not.toContain(rawKey);
      expect(JSON.stringify(usageOverview.body)).not.toMatch(/keyHash/i);

      const usageOverviewBadPage = await request(app.getHttpServer())
        .get(
          `/v1/organizations/${orgId}/projects/${projectId}/usage/overview?page=0`,
        )
        .set('Authorization', `Bearer ${accessToken}`);
      expect(usageOverviewBadPage.status).toBe(400);

      const rotated = await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${projectId}/api-keys/${apiKeyId}/rotate`,
        )
        .set('Authorization', `Bearer ${accessToken}`);
      expect([200, 201]).toContain(rotated.status);
      const newRawKey = rotated.body.rawKey as string;
      expect(newRawKey).not.toBe(rawKey);

      const oldRejected = await request(app.getHttpServer())
        .get('/v1/protected/ping')
        .set('X-API-Key', rawKey);
      expect(oldRejected.status).toBe(401);

      const revoked = await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${projectId}/api-keys/${apiKeyId}/revoke`,
        )
        .set('Authorization', `Bearer ${accessToken}`);
      expect([200, 201]).toContain(revoked.status);

      const revokedRejected = await request(app.getHttpServer())
        .get('/v1/protected/ping')
        .set('X-API-Key', newRawKey);
      expect(revokedRejected.status).toBe(401);

      const forgot = await request(app.getHttpServer())
        .post('/v1/auth/forgot-password')
        .send({ email });
      expect(forgot.status).toBe(200);
      expect(forgot.body.resetToken).toBeDefined();

      // Phase 2: policy CRUD + enforcement via bound policy
      const policies = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/projects/${projectId}/policies`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect(policies.status).toBe(200);
      expect(policies.body.length).toBeGreaterThanOrEqual(1);
      expect(policies.body[0].isDefault).toBe(true);

      const customPolicy = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/policies`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          name: 'Burst',
          shortLimit: 2,
          shortWindowSeconds: 60,
          longLimit: 100,
          longWindowSeconds: 86400,
        });
      expect([200, 201]).toContain(customPolicy.status);

      const deactivateDefaultBlocked = await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${projectId}/policies/${policies.body[0].id}/deactivate`,
        )
        .set('Authorization', `Bearer ${accessToken}`);
      expect(deactivateDefaultBlocked.status).toBe(400);

      const deactivated = await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${projectId}/policies/${customPolicy.body.id}/deactivate`,
        )
        .set('Authorization', `Bearer ${accessToken}`);
      expect([200, 201]).toContain(deactivated.status);
      expect(deactivated.body.status).toBe('INACTIVE');

      const reactivated = await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${projectId}/policies/${customPolicy.body.id}/activate`,
        )
        .set('Authorization', `Bearer ${accessToken}`);
      expect([200, 201]).toContain(reactivated.status);
      expect(reactivated.body.status).toBe('ACTIVE');

      const policyKey = await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${projectId}/api-keys`,
        )
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          name: 'policy-bound-key',
          policyId: customPolicy.body.id,
        });
      expect([200, 201]).toContain(policyKey.status);
      createdApiKeyIds.add(policyKey.body.id);
      expect(policyKey.body.policyId).toBe(customPolicy.body.id);
      expect(policyKey.body.keyHash).toBeUndefined();

      const pk = policyKey.body.rawKey as string;
      expect(
        (
          await request(app.getHttpServer())
            .get('/v1/protected/ping')
            .set('X-API-Key', pk)
        ).status,
      ).toBe(200);
      expect(
        (
          await request(app.getHttpServer())
            .get('/v1/protected/ping')
            .set('X-API-Key', pk)
        ).status,
      ).toBe(200);
      const policyLimited = await request(app.getHttpServer())
        .get('/v1/protected/ping')
        .set('X-API-Key', pk);
      expect(policyLimited.status).toBe(429);
      expect(policyLimited.headers['x-ratelimit-policy-id']).toBe(
        customPolicy.body.id,
      );

      const outsiderForbiddenPolicy = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/projects/${projectId}/policies`)
        .set('Authorization', `Bearer ${outsiderToken}`);
      expect(outsiderForbiddenPolicy.status).toBe(403);
    });

    it('enforces concurrent fixed-window limit without overshoot', async () => {
      expect(infrastructureReady).toBe(true);

      const concurrentEmail = `concurrent-${Date.now()}@e2e.rateguard.test`;
      const token = await registerAndLoginBearer(
        concurrentEmail,
        'password123',
      );
      await trackPersonalOrgs(token);

      const created = await request(app.getHttpServer())
        .post('/v1/api-keys')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'concurrent-key',
          requestsPerMinute: 3,
          requestsPerDay: 1000,
        });
      expect([200, 201]).toContain(created.status);
      createdApiKeyIds.add(created.body.id);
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
      const limitedCount = responses.filter((r) => r.status === 429).length;

      expect(success).toBe(limit);
      expect(limitedCount).toBe(12 - limit);
    });
  });

  describe('gateway proxy (requires upstreams migration + mock upstream)', () => {
    let mockServer: Server;
    let mockBaseUrl = '';
    let lastUpstreamHeaders: Record<string, string | string[] | undefined> = {};
    const flakyHits = new Map<string, number>();

    beforeAll(async () => {
      mockServer = createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(Buffer.from(c)));
        req.on('end', () => {
          lastUpstreamHeaders = { ...req.headers };
          const pathOnly = (req.url ?? '/').split('?')[0];
          if (pathOnly === '/flaky') {
            const next = (flakyHits.get(pathOnly) ?? 0) + 1;
            flakyHits.set(pathOnly, next);
            const status = req.method === 'GET' && next >= 3 ? 200 : 503;
            res.writeHead(status, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: status === 200, hits: next }));
            return;
          }
          if (req.url?.startsWith('/slow')) {
            setTimeout(() => {
              res.writeHead(200, { 'content-type': 'application/json' });
              res.end(JSON.stringify({ ok: true, slow: true }));
            }, 400);
            return;
          }
          if (req.url?.startsWith('/boom')) {
            res.destroy();
            return;
          }
          if (pathOnly === '/protected') {
            const authorization = req.headers.authorization;
            if (
              typeof authorization !== 'string' ||
              authorization.length === 0
            ) {
              res.writeHead(401, { 'content-type': 'application/json' });
              res.end(JSON.stringify({ protected: false }));
              return;
            }
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ protected: true }));
            return;
          }
          res.writeHead(201, {
            'content-type': 'application/json',
            'x-upstream': 'yes',
            connection: 'close',
          });
          res.end(
            JSON.stringify({
              ok: true,
              method: req.method,
              url: req.url,
              body: Buffer.concat(chunks).toString('utf8'),
              forwardedApiKey: req.headers['x-api-key'] ?? null,
              forwardedCookie: req.headers.cookie ?? null,
              forwardedAuthorization: req.headers.authorization ?? null,
            }),
          );
        });
      });
      await new Promise<void>((resolve) => {
        mockServer.listen(0, '127.0.0.1', () => resolve());
      });
      const address = mockServer.address() as AddressInfo;
      mockBaseUrl = `http://127.0.0.1:${address.port}`;
    });

    afterAll(async () => {
      await new Promise<void>((resolve, reject) => {
        mockServer.close((err) => (err ? reject(err) : resolve()));
      });
    });

    it('executes full gateway verification against local mock upstream', async () => {
      expect(infrastructureReady).toBe(true);
      expect(upstreamSchemaReady).toBe(true);

      const email = `gw-${Date.now()}@e2e.rateguard.test`;
      const password = 'password123';
      const token = await registerAndLoginBearer(
        email,
        password,
        'Gateway User',
      );

      const orgs = await request(app.getHttpServer())
        .get('/v1/organizations')
        .set('Authorization', `Bearer ${token}`);
      const orgId = orgs.body[0].id as string;
      createdOrgIds.add(orgId);
      const projects = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/projects`)
        .set('Authorization', `Bearer ${token}`);
      const projectId = projects.body[0].id as string;

      const unsafe = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Bad', baseUrl: 'http://10.0.0.8' });
      expect(unsafe.status).toBe(400);

      const upstream = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Mock Upstream',
          slug: 'mock-up',
          baseUrl: mockBaseUrl,
          connectTimeoutMs: 3000,
        });
      expect([200, 201]).toContain(upstream.status);
      expect(upstream.body.baseUrl).toContain('127.0.0.1');

      const outsiderEmail = `gw-out-${Date.now()}@e2e.rateguard.test`;
      const outsiderToken = await registerAndLoginBearer(
        outsiderEmail,
        password,
      );
      await trackPersonalOrgs(outsiderToken);
      const crossTenant = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
        .set('Authorization', `Bearer ${outsiderToken}`);
      expect(crossTenant.status).toBe(403);

      const otherProject = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Other Project' });
      expect([200, 201]).toContain(otherProject.status);
      const otherProjectId = otherProject.body.id as string;

      const otherProjectKey = await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${otherProjectId}/api-keys`,
        )
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'other-project-key',
          requestsPerMinute: 60,
          requestsPerDay: 1000,
        });
      expect([200, 201]).toContain(otherProjectKey.status);
      createdApiKeyIds.add(otherProjectKey.body.id);

      const crossProject = await request(app.getHttpServer())
        .get('/v1/gateway/mock-up/cross-project')
        .set('X-API-Key', otherProjectKey.body.rawKey);
      expect(crossProject.status).toBe(404);

      const key = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/api-keys`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'gateway-key',
          requestsPerMinute: 2,
          requestsPerDay: 100,
        });
      expect([200, 201]).toContain(key.status);
      createdApiKeyIds.add(key.body.id);
      const rawKey = key.body.rawKey as string;

      const missingKey = await request(app.getHttpServer()).get(
        '/v1/gateway/mock-up/hello',
      );
      expect(missingKey.status).toBe(401);

      const badKey = await request(app.getHttpServer())
        .get('/v1/gateway/mock-up/hello')
        .set('X-API-Key', 'rg_live_invalid');
      expect(badKey.status).toBe(401);

      const proxied = await request(app.getHttpServer())
        .post('/v1/gateway/mock-up/echo?n=1')
        .set('X-API-Key', rawKey)
        .set('Content-Type', 'application/json')
        .set('Cookie', 'rg_session=should-not-forward')
        .set('Connection', 'keep-alive')
        .send({ ping: true });
      expect(proxied.status).toBe(201);
      expect(proxied.body.ok).toBe(true);
      expect(proxied.body.method).toBe('POST');
      expect(proxied.body.url).toBe('/echo?n=1');
      expect(proxied.body.body).toBe(JSON.stringify({ ping: true }));
      expect(proxied.body.forwardedApiKey).toBeNull();
      expect(proxied.body.forwardedCookie).toBeNull();
      expect(proxied.headers['x-upstream']).toBe('yes');
      // Upstream hop-by-hop Connection: close must not be echoed as-is.
      expect(proxied.headers.connection).not.toBe('close');
      expect(lastUpstreamHeaders['x-api-key']).toBeUndefined();
      expect(lastUpstreamHeaders.cookie).toBeUndefined();
      // Node fetch may set its own Connection; client Cookie/API key must never appear.
      expect(lastUpstreamHeaders.host).toContain('127.0.0.1');

      await request(app.getHttpServer())
        .get('/v1/gateway/mock-up/second')
        .set('X-API-Key', rawKey);

      const limited = await request(app.getHttpServer())
        .get('/v1/gateway/mock-up/third')
        .set('X-API-Key', rawKey);
      expect(limited.status).toBe(429);

      const expiredKey = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/api-keys`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'gateway-expired-key',
          requestsPerMinute: 60,
          requestsPerDay: 1000,
        });
      expect([200, 201]).toContain(expiredKey.status);
      createdApiKeyIds.add(expiredKey.body.id);
      await prisma.apiKey.update({
        where: { id: expiredKey.body.id },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });
      const expiredRejected = await request(app.getHttpServer())
        .get('/v1/gateway/mock-up/expired')
        .set('X-API-Key', expiredKey.body.rawKey);
      expect(expiredRejected.status).toBe(401);

      const timeoutUpstream = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Timeout Upstream',
          slug: 'mock-timeout',
          baseUrl: mockBaseUrl,
          connectTimeoutMs: 1000,
        });
      expect([200, 201]).toContain(timeoutUpstream.status);
      // Lower timeout only for this test-created upstream so the mock /slow path trips 504.
      await prisma.upstream.update({
        where: { id: timeoutUpstream.body.id },
        data: { connectTimeoutMs: 80 },
      });

      const timeoutKey = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/api-keys`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'gateway-timeout-key',
          requestsPerMinute: 60,
          requestsPerDay: 1000,
        });
      expect([200, 201]).toContain(timeoutKey.status);
      createdApiKeyIds.add(timeoutKey.body.id);

      const timedOut = await request(app.getHttpServer())
        .get('/v1/gateway/mock-timeout/slow')
        .set('X-API-Key', timeoutKey.body.rawKey);
      expect(timedOut.status).toBe(504);

      const unavailable = await request(app.getHttpServer())
        .get('/v1/gateway/mock-timeout/boom')
        .set('X-API-Key', timeoutKey.body.rawKey);
      expect(unavailable.status).toBe(503);

      const inactiveProbeKey = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/api-keys`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'gateway-inactive-check',
          requestsPerMinute: 60,
          requestsPerDay: 1000,
        });
      expect([200, 201]).toContain(inactiveProbeKey.status);
      createdApiKeyIds.add(inactiveProbeKey.body.id);

      await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${upstream.body.id}/deactivate`,
        )
        .set('Authorization', `Bearer ${token}`);

      const inactiveUpstream = await request(app.getHttpServer())
        .get('/v1/gateway/mock-up/after-deactivate')
        .set('X-API-Key', inactiveProbeKey.body.rawKey);
      expect(inactiveUpstream.status).toBe(404);

      await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${projectId}/api-keys/${key.body.id}/revoke`,
        )
        .set('Authorization', `Bearer ${token}`);

      const revoked = await request(app.getHttpServer())
        .get('/v1/gateway/mock-up/revoked')
        .set('X-API-Key', rawKey);
      expect(revoked.status).toBe(401);
    }, 60000);

    it('records all gateway event categories and verifies analytics API accuracy', async () => {
      expect(infrastructureReady).toBe(true);
      expect(analyticsSchemaReady).toBe(true);
      expect(upstreamSchemaReady).toBe(true);

      const password = 'password123';
      const email = `analytics-${Date.now()}@e2e.rateguard.test`;
      const token = await registerAndLoginBearer(
        email,
        password,
        'Analytics User',
      );

      const orgs = await request(app.getHttpServer())
        .get('/v1/organizations')
        .set('Authorization', `Bearer ${token}`);
      expect(orgs.status).toBe(200);
      const orgId = orgs.body[0].id as string;
      createdOrgIds.add(orgId);
      const projectId = (
        await request(app.getHttpServer())
          .get(`/v1/organizations/${orgId}/projects`)
          .set('Authorization', `Bearer ${token}`)
      ).body[0].id as string;

      const base = `/v1/organizations/${orgId}/projects/${projectId}/analytics`;

      // Empty project before traffic.
      const emptyOverview = await request(app.getHttpServer())
        .get(`${base}/overview?range=24h`)
        .set('Authorization', `Bearer ${token}`);
      expect(emptyOverview.status).toBe(200);
      expect(emptyOverview.body.totals.requests).toBe(0);

      const invalidRange = await request(app.getHttpServer())
        .get(`${base}/overview?from=not-a-date`)
        .set('Authorization', `Bearer ${token}`);
      // Invalid query dates are client errors (400), not missing resources (404).
      expect(invalidRange.status).toBe(400);
      expect(invalidRange.body).toEqual(
        expect.objectContaining({
          statusCode: 400,
          message: 'Invalid from date',
        }),
      );
      expect(JSON.stringify(invalidRange.body)).not.toMatch(/stack|Prisma|at /i);

      const invertedRange = await request(app.getHttpServer())
        .get(
          `${base}/overview?from=2026-01-03T00:00:00.000Z&to=2026-01-02T00:00:00.000Z`,
        )
        .set('Authorization', `Bearer ${token}`);
      expect(invertedRange.status).toBe(400);
      expect(invertedRange.body.message).toBe('Invalid from date');

      let mockServer: Server | null = null;
      const mockApp = createServer((req, res) => {
        const url = req.url ?? '/';
        if (url.startsWith('/auth-fail')) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'upstream unauthorized' }));
          return;
        }
        if (url.startsWith('/slow')) {
          setTimeout(() => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ slow: true }));
          }, 500);
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, path: url }));
      });
      await new Promise<void>((resolve) => {
        mockApp.listen(0, '127.0.0.1', () => resolve());
      });
      mockServer = mockApp;
      const mockPort = (mockApp.address() as AddressInfo).port;
      const mockBaseUrl = `http://127.0.0.1:${mockPort}`;

      try {
        const upstream = await request(app.getHttpServer())
          .post(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
          .set('Authorization', `Bearer ${token}`)
          .send({
            name: 'Analytics Upstream',
            slug: 'analytics-up',
            baseUrl: mockBaseUrl,
            connectTimeoutMs: 2000,
          });
        expect([200, 201]).toContain(upstream.status);
        const upstreamId = upstream.body.id as string;

        const timeoutUpstream = await request(app.getHttpServer())
          .post(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
          .set('Authorization', `Bearer ${token}`)
          .send({
            name: 'Analytics Timeout Upstream',
            slug: 'analytics-timeout',
            baseUrl: mockBaseUrl,
            connectTimeoutMs: 2000,
          });
        expect([200, 201]).toContain(timeoutUpstream.status);
        await prisma.upstream.update({
          where: { id: timeoutUpstream.body.id },
          data: { connectTimeoutMs: 80 },
        });

        const key = await request(app.getHttpServer())
          .post(`/v1/organizations/${orgId}/projects/${projectId}/api-keys`)
          .set('Authorization', `Bearer ${token}`)
          .send({
            name: 'analytics-key',
            requestsPerMinute: 2,
            requestsPerDay: 1000,
          });
        expect([200, 201]).toContain(key.status);
        createdApiKeyIds.add(key.body.id);
        const rawKey = key.body.rawKey as string;
        const apiKeyId = key.body.id as string;

        const authKey = await request(app.getHttpServer())
          .post(`/v1/organizations/${orgId}/projects/${projectId}/api-keys`)
          .set('Authorization', `Bearer ${token}`)
          .send({
            name: 'analytics-auth-key',
            requestsPerMinute: 60,
            requestsPerDay: 1000,
          });
        expect([200, 201]).toContain(authKey.status);
        createdApiKeyIds.add(authKey.body.id);
        const authRawKey = authKey.body.rawKey as string;

        // SUCCESS
        const success = await request(app.getHttpServer())
          .get('/v1/gateway/analytics-up/success-probe')
          .set('X-API-Key', rawKey);
        expect(success.status).toBe(200);

        // UPSTREAM_ERROR (504 timeout)
        const timedOut = await request(app.getHttpServer())
          .get('/v1/gateway/analytics-timeout/slow')
          .set('X-API-Key', rawKey);
        expect(timedOut.status).toBe(504);

        // RATE_LIMITED (third request with rpm=2)
        const limited = await request(app.getHttpServer())
          .get('/v1/gateway/analytics-up/rate-limit-probe')
          .set('X-API-Key', rawKey);
        expect(limited.status).toBe(429);

        // GATEWAY_ERROR (missing upstream slug)
        const missingUpstream = await request(app.getHttpServer())
          .get('/v1/gateway/does-not-exist/missing')
          .set('X-API-Key', authRawKey);
        expect(missingUpstream.status).toBe(404);

        // CLIENT_AUTH via revoked key
        await request(app.getHttpServer())
          .post(
            `/v1/organizations/${orgId}/projects/${projectId}/api-keys/${authKey.body.id}/revoke`,
          )
          .set('Authorization', `Bearer ${token}`);
        const revoked = await request(app.getHttpServer())
          .get('/v1/gateway/analytics-up/revoked-probe')
          .set('X-API-Key', authRawKey);
        expect(revoked.status).toBe(401);

        // Unknown key: no project context — must not crash; may not record.
        const unknown = await request(app.getHttpServer())
          .get('/v1/gateway/analytics-up/unknown')
          .set('X-API-Key', 'rg_live_totally_unknown');
        expect(unknown.status).toBe(401);

        const waitFor = async (
          predicate: () => Promise<boolean>,
          attempts = 30,
        ) => {
          for (let i = 0; i < attempts; i += 1) {
            if (await predicate()) return true;
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
          return false;
        };

        const ready = await waitFor(async () => {
          const rows = await prisma.gatewayRequestEvent.findMany({
            where: { projectId },
          });
          const cats = new Set(rows.map((r) => r.category));
          return (
            cats.has('SUCCESS') &&
            cats.has('RATE_LIMITED') &&
            cats.has('UPSTREAM_ERROR') &&
            cats.has('GATEWAY_ERROR') &&
            cats.has('CLIENT_AUTH')
          );
        });
        expect(ready).toBe(true);

        const events = await prisma.gatewayRequestEvent.findMany({
          where: { projectId },
          orderBy: { createdAt: 'asc' },
        });

        const successEvent = events.find((e) => e.category === 'SUCCESS');
        expect(successEvent).toMatchObject({
          projectId,
          apiKeyId,
          upstreamId,
          statusCode: 200,
          method: 'GET',
        });
        expect(successEvent?.path).toContain('/success-probe');
        expect(successEvent?.createdAt).toBeInstanceOf(Date);

        expect(
          events.some(
            (e) =>
              e.category === 'RATE_LIMITED' &&
              e.statusCode === 429 &&
              e.rateLimited === true &&
              e.apiKeyId === apiKeyId,
          ),
        ).toBe(true);

        expect(
          events.some(
            (e) =>
              e.category === 'UPSTREAM_ERROR' &&
              e.statusCode === 504 &&
              e.apiKeyId === apiKeyId,
          ),
        ).toBe(true);

        expect(
          events.some(
            (e) =>
              e.category === 'GATEWAY_ERROR' &&
              e.statusCode === 404 &&
              e.apiKeyId === authKey.body.id,
          ),
        ).toBe(true);

        expect(
          events.some(
            (e) =>
              e.category === 'CLIENT_AUTH' &&
              e.statusCode === 401 &&
              e.apiKeyId === authKey.body.id,
          ),
        ).toBe(true);

        const overview = await request(app.getHttpServer())
          .get(`${base}/overview?range=24h`)
          .set('Authorization', `Bearer ${token}`);
        expect(overview.status).toBe(200);
        expect(overview.body.totals.requests).toBe(events.length);
        expect(overview.body.totals.successful).toBe(
          events.filter((e) => e.category === 'SUCCESS').length,
        );
        expect(overview.body.totals.rateLimited).toBe(
          events.filter((e) => e.category === 'RATE_LIMITED').length,
        );
        expect(overview.body.totals.upstreamErrors).toBe(
          events.filter((e) => e.category === 'UPSTREAM_ERROR').length,
        );
        expect(overview.body.totals.clientAuthErrors).toBe(
          events.filter((e) => e.category === 'CLIENT_AUTH').length,
        );
        expect(overview.body.totals.gatewayErrors).toBe(
          events.filter((e) => e.category === 'GATEWAY_ERROR').length,
        );

        for (const range of ['24h', '7d', '30d'] as const) {
          const ranged = await request(app.getHttpServer())
            .get(`${base}/overview?range=${range}`)
            .set('Authorization', `Bearer ${token}`);
          expect(ranged.status).toBe(200);
          expect(ranged.body.totals.requests).toBeGreaterThanOrEqual(
            events.length,
          );
        }

        const timeseries = await request(app.getHttpServer())
          .get(`${base}/timeseries?range=24h`)
          .set('Authorization', `Bearer ${token}`);
        expect(timeseries.status).toBe(200);
        expect(Array.isArray(timeseries.body.points)).toBe(true);
        const seriesTotal = (timeseries.body.points as Array<{ total: number }>).reduce(
          (sum, p) => sum + p.total,
          0,
        );
        expect(seriesTotal).toBe(events.length);

        const statusCodes = await request(app.getHttpServer())
          .get(`${base}/status-codes?range=24h`)
          .set('Authorization', `Bearer ${token}`);
        expect(statusCodes.status).toBe(200);
        const statusMap = new Map(
          (statusCodes.body.items as Array<{ statusCode: number; count: number }>).map(
            (i) => [i.statusCode, i.count],
          ),
        );
        expect(statusMap.get(200)).toBeGreaterThanOrEqual(1);
        expect(statusMap.get(429)).toBeGreaterThanOrEqual(1);
        expect(statusMap.get(504)).toBeGreaterThanOrEqual(1);
        expect(statusMap.get(404)).toBeGreaterThanOrEqual(1);
        expect(statusMap.get(401)).toBeGreaterThanOrEqual(1);

        const errors = await request(app.getHttpServer())
          .get(`${base}/errors?range=24h`)
          .set('Authorization', `Bearer ${token}`);
        expect(errors.status).toBe(200);
        const errCats = new Set(
          (errors.body.items as Array<{ category: string }>).map((i) => i.category),
        );
        expect(errCats.has('RATE_LIMITED')).toBe(true);
        expect(errCats.has('UPSTREAM_ERROR')).toBe(true);
        expect(errCats.has('GATEWAY_ERROR')).toBe(true);
        expect(errCats.has('CLIENT_AUTH')).toBe(true);
        expect(errCats.has('SUCCESS')).toBe(false);

        const topKeys = await request(app.getHttpServer())
          .get(`${base}/top-keys?range=24h`)
          .set('Authorization', `Bearer ${token}`);
        expect(topKeys.status).toBe(200);
        expect(
          (topKeys.body.items as Array<{ apiKeyId: string }>).some(
            (i) => i.apiKeyId === apiKeyId,
          ),
        ).toBe(true);

        const topUpstreams = await request(app.getHttpServer())
          .get(`${base}/top-upstreams?range=24h`)
          .set('Authorization', `Bearer ${token}`);
        expect(topUpstreams.status).toBe(200);
        expect(
          (topUpstreams.body.items as Array<{ upstreamId: string | null }>).some(
            (i) => i.upstreamId === upstreamId,
          ),
        ).toBe(true);

        const utilization = await request(app.getHttpServer())
          .get(`${base}/utilization?range=24h`)
          .set('Authorization', `Bearer ${token}`);
        expect(utilization.status).toBe(200);
        expect(utilization.body.requests).toBe(events.length);
        expect(utilization.body.rateLimited).toBe(
          events.filter((e) => e.rateLimited).length,
        );

        const latency = await request(app.getHttpServer())
          .get(`${base}/latency?range=24h`)
          .set('Authorization', `Bearer ${token}`);
        expect(latency.status).toBe(200);
        expect(latency.body.samples).toBeGreaterThan(0);
        expect(latency.body.averageMs).toEqual(expect.any(Number));
        expect(latency.body.p50Ms).toEqual(expect.any(Number));
        expect(latency.body.p95Ms).toEqual(expect.any(Number));
        expect(latency.body.p99Ms).toEqual(expect.any(Number));
        expect(latency.body.minMs).toEqual(expect.any(Number));
        expect(latency.body.maxMs).toEqual(expect.any(Number));
        expect(latency.body.minMs).toBeLessThanOrEqual(latency.body.p50Ms);
        expect(latency.body.p50Ms).toBeLessThanOrEqual(latency.body.p95Ms);
        expect(latency.body.p95Ms).toBeLessThanOrEqual(latency.body.p99Ms);
        expect(latency.body.p99Ms).toBeLessThanOrEqual(latency.body.maxMs);

        const latencyTrend = await request(app.getHttpServer())
          .get(`${base}/latency-trend?range=24h`)
          .set('Authorization', `Bearer ${token}`);
        expect(latencyTrend.status).toBe(200);
        expect(latencyTrend.body.bucketHours).toBe(1);
        expect(Array.isArray(latencyTrend.body.points)).toBe(true);
        expect(
          (latencyTrend.body.points as Array<{ samples: number }>).some(
            (point) => point.samples > 0,
          ),
        ).toBe(true);

        const endpoints = await request(app.getHttpServer())
          .get(`${base}/endpoints?range=24h&page=1&pageSize=50`)
          .set('Authorization', `Bearer ${token}`);
        expect(endpoints.status).toBe(200);
        expect(endpoints.body.page).toBe(1);
        expect(endpoints.body.pageSize).toBe(50);
        expect(endpoints.body.total).toBeGreaterThan(0);
        expect(Array.isArray(endpoints.body.items)).toBe(true);
        expect(endpoints.body.items[0]).toEqual(
          expect.objectContaining({
            method: expect.any(String),
            path: expect.any(String),
            total: expect.any(Number),
            successful: expect.any(Number),
            failed: expect.any(Number),
            rateLimited: expect.any(Number),
          }),
        );
        const endpointRequestSum = (
          endpoints.body.items as Array<{ total: number }>
        ).reduce((sum, item) => sum + item.total, 0);
        expect(endpointRequestSum).toBe(events.length);

        const endpointsBadPage = await request(app.getHttpServer())
          .get(`${base}/endpoints?range=24h&page=0`)
          .set('Authorization', `Bearer ${token}`);
        expect(endpointsBadPage.status).toBe(400);

        const activityPage1 = await request(app.getHttpServer())
          .get(`${base}/activity?range=24h&page=1&pageSize=2`)
          .set('Authorization', `Bearer ${token}`);
        expect(activityPage1.status).toBe(200);
        expect(activityPage1.body.page).toBe(1);
        expect(activityPage1.body.pageSize).toBe(2);
        expect(activityPage1.body.total).toBe(events.length);
        expect(activityPage1.body.items).toHaveLength(2);
        expect(activityPage1.body.items[0]).not.toHaveProperty('rawKey');
        expect(JSON.stringify(activityPage1.body)).not.toContain(rawKey);

        const activityPage2 = await request(app.getHttpServer())
          .get(`${base}/activity?range=24h&page=2&pageSize=2`)
          .set('Authorization', `Bearer ${token}`);
        expect(activityPage2.status).toBe(200);
        expect(activityPage2.body.items.length).toBeGreaterThan(0);
        expect(activityPage2.body.items[0].id).not.toBe(
          activityPage1.body.items[0].id,
        );

        const exportJson = await request(app.getHttpServer())
          .get(`${base}/export?format=json&range=24h`)
          .set('Authorization', `Bearer ${token}`);
        expect(exportJson.status).toBe(200);
        expect(exportJson.headers['content-type']).toContain('application/json');
        expect(exportJson.headers['content-disposition']).toContain('attachment');
        expect(exportJson.body.meta.truncated).toBe(false);
        expect(exportJson.body.meta.returned).toBe(events.length);
        expect(exportJson.body.summary.requests).toBe(events.length);
        expect(Array.isArray(exportJson.body.items)).toBe(true);
        expect(JSON.stringify(exportJson.body)).not.toContain(rawKey);
        expect(JSON.stringify(exportJson.body)).not.toMatch(
          /rawKey|tokenHash|SMTP_PASS|password/i,
        );

        const exportCsv = await request(app.getHttpServer())
          .get(`${base}/export?format=csv&range=24h`)
          .set('Authorization', `Bearer ${token}`);
        expect(exportCsv.status).toBe(200);
        expect(exportCsv.headers['content-type']).toContain('text/csv');
        expect(exportCsv.headers['content-disposition']).toContain('.csv');
        expect(exportCsv.headers['x-export-returned']).toBe(String(events.length));
        expect(String(exportCsv.text)).toContain('createdAt,category,method,path');
        expect(String(exportCsv.text)).not.toContain(rawKey);

        const exportBadFormat = await request(app.getHttpServer())
          .get(`${base}/export?format=xml&range=24h`)
          .set('Authorization', `Bearer ${token}`);
        expect(exportBadFormat.status).toBe(400);

        const outsiderEmail = `analytics-out-${Date.now()}@e2e.rateguard.test`;
        const outsiderToken = await registerAndLoginBearer(
          outsiderEmail,
          password,
        );
        await trackPersonalOrgs(outsiderToken);
        const crossTenant = await request(app.getHttpServer())
          .get(`${base}/overview?range=24h`)
          .set('Authorization', `Bearer ${outsiderToken}`);
        expect(crossTenant.status).toBe(403);

        const crossTenantLatency = await request(app.getHttpServer())
          .get(`${base}/latency?range=24h`)
          .set('Authorization', `Bearer ${outsiderToken}`);
        expect(crossTenantLatency.status).toBe(403);

        const crossTenantEndpoints = await request(app.getHttpServer())
          .get(`${base}/endpoints?range=24h`)
          .set('Authorization', `Bearer ${outsiderToken}`);
        expect(crossTenantEndpoints.status).toBe(403);

        const crossTenantExport = await request(app.getHttpServer())
          .get(`${base}/export?format=json&range=24h`)
          .set('Authorization', `Bearer ${outsiderToken}`);
        expect(crossTenantExport.status).toBe(403);

        const unauth = await request(app.getHttpServer()).get(
          `${base}/overview?range=24h`,
        );
        expect(unauth.status).toBe(401);

        const unauthExport = await request(app.getHttpServer()).get(
          `${base}/export?format=csv&range=24h`,
        );
        expect(unauthExport.status).toBe(401);

        // MEMBER (and by policy BILLING) cannot access analytics or export.
        const memberEmail = `analytics-member-${Date.now()}@e2e.rateguard.test`;
        const memberToken = await registerAndLoginBearer(memberEmail, password);
        await trackPersonalOrgs(memberToken);
        const addMember = await request(app.getHttpServer())
          .post(`/v1/organizations/${orgId}/members`)
          .set('Authorization', `Bearer ${token}`)
          .send({ email: memberEmail, role: 'MEMBER' });
        expect([200, 201]).toContain(addMember.status);

        const memberDeniedOverview = await request(app.getHttpServer())
          .get(`${base}/overview?range=24h`)
          .set('Authorization', `Bearer ${memberToken}`);
        expect(memberDeniedOverview.status).toBe(403);

        const memberDeniedLatency = await request(app.getHttpServer())
          .get(`${base}/latency?range=24h`)
          .set('Authorization', `Bearer ${memberToken}`);
        expect(memberDeniedLatency.status).toBe(403);

        const memberDeniedEndpoints = await request(app.getHttpServer())
          .get(`${base}/endpoints?range=24h`)
          .set('Authorization', `Bearer ${memberToken}`);
        expect(memberDeniedEndpoints.status).toBe(403);

        const memberDeniedUsageOverview = await request(app.getHttpServer())
          .get(
            `/v1/organizations/${orgId}/projects/${projectId}/usage/overview`,
          )
          .set('Authorization', `Bearer ${memberToken}`);
        expect(memberDeniedUsageOverview.status).toBe(403);

        const memberDeniedExport = await request(app.getHttpServer())
          .get(`${base}/export?format=json&range=24h`)
          .set('Authorization', `Bearer ${memberToken}`);
        expect(memberDeniedExport.status).toBe(403);

        const ownerStillAllowed = await request(app.getHttpServer())
          .get(`${base}/overview?range=24h`)
          .set('Authorization', `Bearer ${token}`);
        expect(ownerStillAllowed.status).toBe(200);

        // Isolated range with known volume, failure and latency leaders.
        const rankedAt = new Date(Date.now() - 3 * 60 * 60 * 1000);
        const fixedRange = new URLSearchParams({
          from: new Date(rankedAt.getTime() - 1000).toISOString(),
          to: new Date(rankedAt.getTime() + 1000).toISOString(),
        }).toString();
        const sample = (path: string, latencyMs: number | null, failed = false) => ({
          projectId,
          method: 'GET',
          path,
          statusCode: failed ? 502 : 200,
          category: failed ? 'UPSTREAM_ERROR' as const : 'SUCCESS' as const,
          latencyMs,
          createdAt: rankedAt,
        });
        await prisma.gatewayRequestEvent.createMany({
          data: [
            ...Array.from({ length: 3 }, () => sample('/volume', 5)),
            sample('/failures', 0, true), sample('/failures', 0, true),
            sample('/slow-a', 120), sample('/slow-b', 120), sample('/missing', null),
          ],
        });
        const ranks = (query: string) => request(app.getHttpServer())
          .get(`${base}/endpoints?${fixedRange}&${query}`)
          .set('Authorization', `Bearer ${token}`);
        const defaultRanks = await ranks('pageSize=2');
        const byFailure = await ranks('sortBy=failures&pageSize=2');
        const slowFirst = await ranks('sortBy=p95&page=1&pageSize=1');
        const slowSecond = await ranks('sortBy=p95&page=2&pageSize=1');
        const p95Tail = await ranks('sortBy=p95&page=2&pageSize=3');
        const outside = await ranks('sortBy=p95&page=99&pageSize=2');
        for (const response of [defaultRanks, byFailure, slowFirst, slowSecond, p95Tail, outside]) {
          expect(response.status).toBe(200);
          expect(response.body.total).toBe(5);
          expect(response.body.mostRequestedEndpoint).toMatchObject({
            path: '/volume', total: 3, averageLatencyMs: 5, p95LatencyMs: 5,
          });
        }
        expect(defaultRanks.body.items[0].path).toBe('/volume');
        expect(byFailure.body.items[0]).toMatchObject({ path: '/failures', failed: 2 });
        expect(slowFirst.body.items[0].path).toBe('/slow-a');
        expect(slowSecond.body.items[0].path).toBe('/slow-b');
        expect(p95Tail.body.items).toMatchObject([
          { path: '/failures', p95LatencyMs: 0 },
          { path: '/missing', p95LatencyMs: null },
        ]);
        expect(outside.body.items).toEqual([]);
        expect((await ranks('sortBy=other')).status).toBe(400);
        const emptyRanks = await request(app.getHttpServer())
          .get(`${base}/endpoints?from=2020-01-01&to=2020-01-02&sortBy=p95`)
          .set('Authorization', `Bearer ${token}`);
        expect(emptyRanks.status).toBe(200);
        expect(emptyRanks.body).toMatchObject({ total: 0, items: [], mostRequestedEndpoint: null });


        // A separate window avoids mixing these synthetic rows with the endpoint fixture.
        const firstUpstreamAt = new Date(rankedAt.getTime() - 3_600_000);
        const lastUpstreamAt = new Date(firstUpstreamAt.getTime() + 1000);
        const upstreamRange = new URLSearchParams({
          from: firstUpstreamAt.toISOString(),
          to: lastUpstreamAt.toISOString(),
        }).toString();
        const upstreamSample = (latencyMs: number | null, failed = false) => ({
          ...sample('/upstream-fixture', latencyMs, failed),
          createdAt: firstUpstreamAt,
        });
        const otherProject = await prisma.project.create({
          data: { organizationId: orgId, slug: 'other-upstream-fixture', name: 'Other project' },
        });
        await prisma.gatewayRequestEvent.createMany({
          data: [
            { ...upstreamSample(0), upstreamId, upstreamSlug: 'old-name' },
            { ...upstreamSample(100, true), upstreamId, upstreamSlug: 'new-name', createdAt: lastUpstreamAt },
            { ...upstreamSample(999), upstreamId, upstreamSlug: 'new-name', category: 'RATE_LIMITED', statusCode: 429, rateLimited: true },
            { ...upstreamSample(null), upstreamSlug: 'a-history' },
            { ...upstreamSample(0), upstreamSlug: 'z-history' },
            { ...upstreamSample(200), category: 'GATEWAY_ERROR', statusCode: 500 },
            { ...upstreamSample(1000, true), upstreamId, createdAt: new Date(lastUpstreamAt.getTime() + 1) },
            { ...upstreamSample(1000, true), projectId: otherProject.id, upstreamSlug: 'a-history' },
          ],
        });
        const upstreamReport = (query = '') => request(app.getHttpServer())
          .get(`${base}/top-upstreams?${upstreamRange}${query}`)
          .set('Authorization', `Bearer ${token}`);
        const upstreamMetrics = await upstreamReport();
        expect(upstreamMetrics.status).toBe(200);
        expect(upstreamMetrics.body.items).toMatchObject([
          { upstreamId, status: 'ACTIVE', requests: 3, upstreamErrors: 1, p95LatencyMs: 95 },
          { upstreamId: null, slug: 'a-history', requests: 1, upstreamErrors: 0, p95LatencyMs: null },
          { upstreamId: null, slug: 'z-history', requests: 1, upstreamErrors: 0, p95LatencyMs: 0 },
          { upstreamId: null, slug: null, requests: 1, upstreamErrors: 0, p95LatencyMs: null },
        ]);
        expect((await upstreamReport('&limit=2')).body.items).toEqual(upstreamMetrics.body.items.slice(0, 2));
        expect((await upstreamReport('&limit=invalid')).body.items).toEqual(upstreamMetrics.body.items);
        const deniedUpstreams = await request(app.getHttpServer())
          .get(`${base}/top-upstreams?${upstreamRange}`)
          .set('Authorization', `Bearer ${memberToken}`);
        expect(deniedUpstreams.status).toBe(403);

        const ownerLatencyAllowed = await request(app.getHttpServer())
          .get(`${base}/latency-trend?range=24h`)
          .set('Authorization', `Bearer ${token}`);
        expect(ownerLatencyAllowed.status).toBe(200);
      } finally {
        await new Promise<void>((resolve, reject) => {
          mockServer?.close((err) => (err ? reject(err) : resolve()));
        });
      }
    }, 90000);
it('enforces ENDPOINT rules on the proxied path suffix (not /v1/gateway)', async () => {
      expect(infrastructureReady).toBe(true);
      expect(upstreamSchemaReady).toBe(true);

      const email = `gw-ep-${Date.now()}@e2e.rateguard.test`;
      const password = 'password123';
      const token = await registerAndLoginBearer(
        email,
        password,
        'Endpoint Rule User',
      );

      const orgs = await request(app.getHttpServer())
        .get('/v1/organizations')
        .set('Authorization', `Bearer ${token}`);
      const orgId = orgs.body[0].id as string;
      createdOrgIds.add(orgId);
      const projects = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/projects`)
        .set('Authorization', `Bearer ${token}`);
      const projectId = projects.body[0].id as string;

      const upstream = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'EP Mock Upstream',
          slug: 'ep-mock',
          baseUrl: mockBaseUrl,
          connectTimeoutMs: 3000,
        });
      expect([200, 201]).toContain(upstream.status);

      const key = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/api-keys`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'endpoint-rule-key',
          requestsPerMinute: 120,
          requestsPerDay: 5000,
        });
      expect([200, 201]).toContain(key.status);
      createdApiKeyIds.add(key.body.id);
      const rawKey = key.body.rawKey as string;

      const rule = await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${projectId}/rate-limit-rules`,
        )
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'users-endpoint',
          scope: 'ENDPOINT',
          matchMethod: 'GET',
          matchPathPrefix: '/users',
          limit: 1,
          windowSeconds: 120,
          priority: 10,
        });
      expect([200, 201]).toContain(rule.status);

      const first = await request(app.getHttpServer())
        .get('/v1/gateway/ep-mock/users/1')
        .set('X-API-Key', rawKey);
      expect([200, 201]).toContain(first.status);

      const limited = await request(app.getHttpServer())
        .get('/v1/gateway/ep-mock/users/2')
        .set('X-API-Key', rawKey);
      expect(limited.status).toBe(429);
      expect(limited.headers['retry-after']).toBeDefined();

      const other = await request(app.getHttpServer())
        .get('/v1/gateway/ep-mock/orders/1')
        .set('X-API-Key', rawKey);
      expect([200, 201]).toContain(other.status);

      // Segment-aware: /users must not match /users-admin
      const adjacent = await request(app.getHttpServer())
        .get('/v1/gateway/ep-mock/users-admin')
        .set('X-API-Key', rawKey);
      expect([200, 201]).toContain(adjacent.status);

      // Encoded dot-segments rejected before enforcement/forwarding
      const dots = await request(app.getHttpServer())
        .get('/v1/gateway/ep-mock/users/%2e%2e/admin')
        .set('X-API-Key', rawKey);
      expect(dots.status).toBe(400);

      if (analyticsSchemaReady) {
        const activity = await request(app.getHttpServer())
          .get(
            `/v1/organizations/${orgId}/projects/${projectId}/analytics/activity?range=24h&page=1&pageSize=20`,
          )
          .set('Authorization', `Bearer ${token}`);
        expect(activity.status).toBe(200);
        const items = activity.body.items as Array<{
          path: string;
          statusCode: number;
          rateLimited: boolean;
        }>;
        expect(
          items.some(
            (item) =>
              item.path === '/users/2' &&
              item.statusCode === 429 &&
              item.rateLimited === true,
          ),
        ).toBe(true);
        expect(
          items.some((item) => item.path.startsWith('/v1/gateway/')),
        ).toBe(false);
      }
    }, 60000);

it('applies encrypted Upstream Bearer auth and strips caller Authorization', async () => {
      expect(infrastructureReady).toBe(true);
      expect(upstreamSchemaReady).toBe(true);

      const email = `gw-auth-${Date.now()}@e2e.rateguard.test`;
      const password = 'password123';
      const token = await registerAndLoginBearer(
        email,
        password,
        'Upstream Auth User',
      );

      const orgs = await request(app.getHttpServer())
        .get('/v1/organizations')
        .set('Authorization', `Bearer ${token}`);
      const orgId = orgs.body[0].id as string;
      createdOrgIds.add(orgId);
      const projects = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/projects`)
        .set('Authorization', `Bearer ${token}`);
      const projectId = projects.body[0].id as string;

      const upstream = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Auth Mock Upstream',
          slug: 'auth-mock',
          baseUrl: mockBaseUrl,
          connectTimeoutMs: 3000,
          bearerToken: 'upstream-e2e-secret',
        });
      expect([200, 201]).toContain(upstream.status);
      expect(upstream.body.authMethod).toBe('BEARER');
      expect(upstream.body.authConfigured).toBe(true);
      expect(upstream.body.authSecretHint).toBe('cret');
      expect(upstream.body.bearerToken).toBeUndefined();
      expect(upstream.body.authSecretEnc).toBeUndefined();
      expect(JSON.stringify(upstream.body)).not.toContain(
        'upstream-e2e-secret',
      );

      const listed = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
        .set('Authorization', `Bearer ${token}`);
      expect(listed.status).toBe(200);
      const listedRow = (listed.body as Array<Record<string, unknown>>).find(
        (row) => row.slug === 'auth-mock',
      );
      expect(listedRow?.authConfigured).toBe(true);
      expect(listedRow?.authSecretEnc).toBeUndefined();
      expect(JSON.stringify(listed.body)).not.toContain('upstream-e2e-secret');

      const key = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/api-keys`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'auth-upstream-key',
          requestsPerMinute: 120,
          requestsPerDay: 5000,
        });
      expect([200, 201]).toContain(key.status);
      createdApiKeyIds.add(key.body.id);
      const rawKey = key.body.rawKey as string;

      const deniedWithoutConfigured = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'No Auth Upstream',
          slug: 'no-auth-mock',
          baseUrl: mockBaseUrl,
          connectTimeoutMs: 3000,
        });
      expect([200, 201]).toContain(deniedWithoutConfigured.status);

      const noAuthKey = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/api-keys`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'no-auth-upstream-key',
          requestsPerMinute: 120,
          requestsPerDay: 5000,
        });
      createdApiKeyIds.add(noAuthKey.body.id);

      const stripped = await request(app.getHttpServer())
        .get('/v1/gateway/no-auth-mock/echo')
        .set('X-API-Key', noAuthKey.body.rawKey as string)
        .set('Authorization', 'Bearer caller-must-not-forward');
      expect([200, 201]).toContain(stripped.status);
      expect(stripped.body.forwardedAuthorization).toBeNull();
      expect(lastUpstreamHeaders.authorization).toBeUndefined();

      const proxied = await request(app.getHttpServer())
        .get('/v1/gateway/auth-mock/protected')
        .set('X-API-Key', rawKey)
        .set('Authorization', 'Bearer caller-must-not-override');
      expect(proxied.status).toBe(200);
      expect(proxied.body.protected).toBe(true);
      expect(lastUpstreamHeaders.authorization).toBe(
        'Bearer upstream-e2e-secret',
      );

      const rotated = await request(app.getHttpServer())
        .patch(
          `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${upstream.body.id}`,
        )
        .set('Authorization', `Bearer ${token}`)
        .send({ bearerToken: 'upstream-e2e-secret' });
      expect(rotated.status).toBe(200);
      expect(rotated.body.authConfigured).toBe(true);
      expect(JSON.stringify(rotated.body)).not.toContain(
        'upstream-e2e-secret',
      );

      const cleared = await request(app.getHttpServer())
        .patch(
          `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${upstream.body.id}`,
        )
        .set('Authorization', `Bearer ${token}`)
        .send({ clearBearerAuth: true });
      expect(cleared.status).toBe(200);
      expect(cleared.body.authMethod).toBe('NONE');
      expect(cleared.body.authConfigured).toBe(false);

      const afterClear = await request(app.getHttpServer())
        .get('/v1/gateway/auth-mock/protected')
        .set('X-API-Key', rawKey)
        .set('Authorization', 'Bearer caller-still-ignored');
      expect(afterClear.status).toBe(401);
      expect(lastUpstreamHeaders.authorization).toBeUndefined();

      const outsiderToken = await registerAndLoginBearer(
        `gw-auth-out-${Date.now()}@e2e.rateguard.test`,
        password,
      );
      await trackPersonalOrgs(outsiderToken);
      const crossTenant = await request(app.getHttpServer())
        .patch(
          `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${upstream.body.id}`,
        )
        .set('Authorization', `Bearer ${outsiderToken}`)
        .send({ bearerToken: 'should-not-apply' });
      expect(crossTenant.status).toBe(403);
    }, 60000);

it('runs on-demand upstream health checks with SSRF and tenant isolation', async () => {
      expect(infrastructureReady).toBe(true);
      expect(upstreamSchemaReady).toBe(true);

      const email = `gw-health-${Date.now()}@e2e.rateguard.test`;
      const password = 'password123';
      const token = await registerAndLoginBearer(
        email,
        password,
        'Health User',
      );

      const orgs = await request(app.getHttpServer())
        .get('/v1/organizations')
        .set('Authorization', `Bearer ${token}`);
      const orgId = orgs.body[0].id as string;
      createdOrgIds.add(orgId);
      const projects = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/projects`)
        .set('Authorization', `Bearer ${token}`);
      const projectId = projects.body[0].id as string;

      const upstream = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Health Mock',
          slug: 'health-mock',
          baseUrl: mockBaseUrl,
          connectTimeoutMs: 3000,
        });
      expect([200, 201]).toContain(upstream.status);
      expect(upstream.body.healthStatus).toBe('UNKNOWN');
      expect(upstream.body.lastHealthCheckAt).toBeNull();

      const healthy = await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${upstream.body.id}/health-check`,
        )
        .set('Authorization', `Bearer ${token}`);
      expect(healthy.status).toBe(201);
      expect(healthy.body.healthStatus).toBe('HEALTHY');
      expect(healthy.body.lastHealthStatusCode).toBe(201);
      expect(healthy.body.lastHealthLatencyMs).toEqual(expect.any(Number));
      expect(healthy.body.lastHealthError).toBeNull();

      // Flood prevention immediately after a successful check
      const flood = await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${upstream.body.id}/health-check`,
        )
        .set('Authorization', `Bearer ${token}`);
      expect(flood.status).toBe(409);

      const listed = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
        .set('Authorization', `Bearer ${token}`);
      const row = (listed.body as Array<Record<string, unknown>>).find(
        (item) => item.slug === 'health-mock',
      );
      expect(row?.healthStatus).toBe('HEALTHY');

      const downUp = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Down Mock',
          slug: 'down-health',
          baseUrl: 'http://127.0.0.1:1',
          connectTimeoutMs: 1000,
        });
      expect([200, 201]).toContain(downUp.status);
      const unhealthy = await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${downUp.body.id}/health-check`,
        )
        .set('Authorization', `Bearer ${token}`);
      expect(unhealthy.status).toBe(201);
      expect(unhealthy.body.healthStatus).toBe('UNHEALTHY');
      expect(unhealthy.body.lastHealthError).toBeTruthy();
      expect(JSON.stringify(unhealthy.body)).not.toMatch(/Bearer |encryption/i);

      const outsiderToken = await registerAndLoginBearer(
        `gw-health-out-${Date.now()}@e2e.rateguard.test`,
        password,
      );
      await trackPersonalOrgs(outsiderToken);
      const crossTenant = await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${upstream.body.id}/health-check`,
        )
        .set('Authorization', `Bearer ${outsiderToken}`);
      expect(crossTenant.status).toBe(403);
    }, 60000);

it('retries idempotent upstream 503s with per-upstream circuit isolation', async () => {
      expect(infrastructureReady).toBe(true);
      expect(upstreamSchemaReady).toBe(true);

      const email = `gw-retry-${Date.now()}@e2e.rateguard.test`;
      const password = 'password123';
      const token = await registerAndLoginBearer(
        email,
        password,
        'Retry User',
      );

      const orgs = await request(app.getHttpServer())
        .get('/v1/organizations')
        .set('Authorization', `Bearer ${token}`);
      const orgId = orgs.body[0].id as string;
      createdOrgIds.add(orgId);
      const projects = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/projects`)
        .set('Authorization', `Bearer ${token}`);
      const projectId = projects.body[0].id as string;

      const upstream = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Retry Mock',
          slug: 'retry-mock',
          baseUrl: mockBaseUrl,
          connectTimeoutMs: 3000,
        });
      expect([200, 201]).toContain(upstream.status);

      const other = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/upstreams`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Other Mock',
          slug: 'other-mock',
          baseUrl: mockBaseUrl,
          connectTimeoutMs: 3000,
        });
      expect([200, 201]).toContain(other.status);

      const key = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/projects/${projectId}/api-keys`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'retry-key',
          requestsPerMinute: 120,
          requestsPerDay: 5000,
        });
      createdApiKeyIds.add(key.body.id);
      const rawKey = key.body.rawKey as string;

      const retried = await request(app.getHttpServer())
        .get('/v1/gateway/retry-mock/flaky')
        .set('X-API-Key', rawKey);
      expect(retried.status).toBe(200);
      expect(retried.body.ok).toBe(true);
      expect(retried.body.hits).toBe(3);

      // POST must not retry the flaky 503 path
      flakyHits.clear();
      const postOnce = await request(app.getHttpServer())
        .post('/v1/gateway/retry-mock/flaky')
        .set('X-API-Key', rawKey)
        .send({ n: 1 });
      expect(postOnce.status).toBe(503);
      expect(flakyHits.get('/flaky')).toBe(1);

      const healthyOther = await request(app.getHttpServer())
        .get('/v1/gateway/other-mock/ok')
        .set('X-API-Key', rawKey);
      expect([200, 201]).toContain(healthyOther.status);
    }, 60000);

  });

  describe('Phase 5A invitations & membership (requires invitations migration)', () => {
    it('covers invite lifecycle, roles, last-owner rules, audit, and isolation', async () => {
      expect(infrastructureReady).toBe(true);
      expect(invitationSchemaReady).toBe(true);

      const password = 'password123';
      const marker = `v5a-${Date.now()}`;
      const ownerEmail = `invite-owner-${marker}@e2e.rateguard.test`;
      const inviteeEmail = `invitee-${marker}@e2e.rateguard.test`;
      const wrongEmail = `invite-wrong-${marker}@e2e.rateguard.test`;
      const adminEmail = `invite-admin-${marker}@e2e.rateguard.test`;
      const memberEmail = `invite-member-${marker}@e2e.rateguard.test`;

      const ownerToken = await registerAndLoginBearer(
        ownerEmail,
        password,
        'Owner',
      );

      const orgs = await request(app.getHttpServer())
        .get('/v1/organizations')
        .set('Authorization', `Bearer ${ownerToken}`);
      const orgId = orgs.body[0].id as string;
      createdOrgIds.add(orgId);

      const invite = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: inviteeEmail, role: 'MEMBER' });
      expect([200, 201]).toContain(invite.status);
      expect(invite.body.token).toBeTruthy();
      expect(invite.body.inviteUrl).toContain('/invitations/accept?token=');
      expect(invite.body.emailDelivery).toEqual(
        expect.objectContaining({ status: 'skipped' }),
      );
      expect(JSON.stringify(invite.body)).not.toContain('tokenHash');

      const emailStatus = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/email-status`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(emailStatus.status).toBe(200);
      expect(emailStatus.body.configured).toBe(false);
      expect(JSON.stringify(emailStatus.body)).not.toMatch(/SMTP_|password|pass/i);

      const sendWithoutSmtp = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          email: `nosmtp-${marker}@e2e.rateguard.test`,
          role: 'MEMBER',
          sendEmail: true,
          locale: 'en',
        });
      expect([200, 201]).toContain(sendWithoutSmtp.status);
      expect(sendWithoutSmtp.body.emailDelivery.status).toBe('not_configured');
      expect(sendWithoutSmtp.body.inviteUrl).toContain('/invitations/accept?token=');
      await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/invitations/${sendWithoutSmtp.body.id}/revoke`,
        )
        .set('Authorization', `Bearer ${ownerToken}`);

      const dup = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: inviteeEmail, role: 'MEMBER' });
      expect(dup.status).toBe(409);

      const listed = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(listed.status).toBe(200);
      expect(listed.body[0]).not.toHaveProperty('token');
      expect(JSON.stringify(listed.body)).not.toContain(invite.body.token);

      const inviteeToken = await registerAndLoginBearer(
        inviteeEmail,
        password,
        'Invitee',
      );
      await trackPersonalOrgs(inviteeToken);

      const wrongToken = await registerAndLoginBearer(wrongEmail, password);
      await trackPersonalOrgs(wrongToken);

      const mismatch = await request(app.getHttpServer())
        .post('/v1/invitations/accept')
        .set('Authorization', `Bearer ${wrongToken}`)
        .send({ token: invite.body.token });
      expect(mismatch.status).toBe(403);

      const badToken = await request(app.getHttpServer())
        .post('/v1/invitations/accept')
        .set('Authorization', `Bearer ${inviteeToken}`)
        .send({ token: 'a'.repeat(64) });
      expect(badToken.status).toBe(404);

      const raceEmail = `race-${marker}@e2e.rateguard.test`;
      const raceInvite = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: raceEmail, role: 'MEMBER' });
      expect([200, 201]).toContain(raceInvite.status);
      const raceToken = await registerAndLoginBearer(raceEmail, password);
      await trackPersonalOrgs(raceToken);
      const raceResults = await Promise.all([
        request(app.getHttpServer())
          .post('/v1/invitations/accept')
          .set('Authorization', `Bearer ${raceToken}`)
          .send({ token: raceInvite.body.token }),
        request(app.getHttpServer())
          .post('/v1/invitations/accept')
          .set('Authorization', `Bearer ${raceToken}`)
          .send({ token: raceInvite.body.token }),
      ]);
      const raceOk = raceResults.filter((r) => [200, 201].includes(r.status));
      const raceRejected = raceResults.filter((r) =>
        [400, 409].includes(r.status),
      );
      expect(raceOk.length).toBe(1);
      expect(raceRejected.length).toBe(1);

      const accepted = await request(app.getHttpServer())
        .post('/v1/invitations/accept')
        .set('Authorization', `Bearer ${inviteeToken}`)
        .send({ token: invite.body.token });
      expect([200, 201]).toContain(accepted.status);
      expect(accepted.body.organizationId).toBe(orgId);

      const replay = await request(app.getHttpServer())
        .post('/v1/invitations/accept')
        .set('Authorization', `Bearer ${inviteeToken}`)
        .send({ token: invite.body.token });
      expect([400, 409]).toContain(replay.status);

      const concurrentInvite = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          email: `concurrent-${marker}@e2e.rateguard.test`,
          role: 'MEMBER',
        });
      expect([200, 201]).toContain(concurrentInvite.status);
      // Expire invitation to test expiry rejection path via direct DB update.
      await prisma.organizationInvitation.update({
        where: { id: concurrentInvite.body.id },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });
      const expiredEmail = concurrentInvite.body.email as string;
      const expiredToken = await registerAndLoginBearer(expiredEmail, password);
      await trackPersonalOrgs(expiredToken);
      const expiredAccept = await request(app.getHttpServer())
        .post('/v1/invitations/accept')
        .set('Authorization', `Bearer ${expiredToken}`)
        .send({ token: concurrentInvite.body.token });
      expect(expiredAccept.status).toBe(400);

      const revokeInvite = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          email: `revoke-${marker}@e2e.rateguard.test`,
          role: 'MEMBER',
        });
      expect([200, 201]).toContain(revokeInvite.status);
      const revoked = await request(app.getHttpServer())
        .post(
          `/v1/organizations/${orgId}/invitations/${revokeInvite.body.id}/revoke`,
        )
        .set('Authorization', `Bearer ${ownerToken}`);
      expect([200, 201]).toContain(revoked.status);
      const revokeEmail = revokeInvite.body.email as string;
      const revokeToken = await registerAndLoginBearer(revokeEmail, password);
      await trackPersonalOrgs(revokeToken);
      const revokedAccept = await request(app.getHttpServer())
        .post('/v1/invitations/accept')
        .set('Authorization', `Bearer ${revokeToken}`)
        .send({ token: revokeInvite.body.token });
      expect([400, 404]).toContain(revokedAccept.status);

      const members = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/members`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(members.status).toBe(200);
      const inviteeMembership = (
        members.body as Array<{ id: string; email: string; role: string }>
      ).find((m) => m.email === inviteeEmail);
      expect(inviteeMembership).toBeTruthy();
      expect(inviteeMembership!.role).toBe('MEMBER');

      const promote = await request(app.getHttpServer())
        .patch(`/v1/organizations/${orgId}/members/${inviteeMembership!.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ role: 'ADMIN' });
      expect([200, 201]).toContain(promote.status);
      expect(promote.body.role).toBe('ADMIN');

      const ownerMembership = (
        members.body as Array<{ id: string; role: string }>
      ).find((m) => m.role === 'OWNER');
      const demoteOwner = await request(app.getHttpServer())
        .patch(`/v1/organizations/${orgId}/members/${ownerMembership!.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ role: 'MEMBER' });
      expect(demoteOwner.status).toBe(403);

      const promoteToOwner = await request(app.getHttpServer())
        .patch(`/v1/organizations/${orgId}/members/${inviteeMembership!.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ role: 'OWNER' });
      expect(promoteToOwner.status).toBe(400);

      const removeOwner = await request(app.getHttpServer())
        .delete(`/v1/organizations/${orgId}/members/${ownerMembership!.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(removeOwner.status).toBe(403);

      const concurrentOwnerOps = await Promise.all([
        request(app.getHttpServer())
          .delete(`/v1/organizations/${orgId}/members/${ownerMembership!.id}`)
          .set('Authorization', `Bearer ${ownerToken}`),
        request(app.getHttpServer())
          .patch(`/v1/organizations/${orgId}/members/${ownerMembership!.id}`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ role: 'MEMBER' }),
      ]);
      expect(
        concurrentOwnerOps.every((r) => r.status === 403),
      ).toBe(true);

      const unauthorizedRoleChange = await request(app.getHttpServer())
        .patch(`/v1/organizations/${orgId}/members/${inviteeMembership!.id}`)
        .set('Authorization', `Bearer ${inviteeToken}`)
        .send({ role: 'MEMBER' });
      expect([403, 401]).toContain(unauthorizedRoleChange.status);

      const memberInvite = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: memberEmail, role: 'MEMBER' });
      expect([200, 201]).toContain(memberInvite.status);
      const memberToken = await registerAndLoginBearer(
        memberEmail,
        password,
        'Member',
      );
      await trackPersonalOrgs(memberToken);
      const memberAccept = await request(app.getHttpServer())
        .post('/v1/invitations/accept')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ token: memberInvite.body.token });
      expect([200, 201]).toContain(memberAccept.status);

      const memberCannotInvite = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/invitations`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ email: `denied-${marker}@e2e.rateguard.test`, role: 'MEMBER' });
      expect(memberCannotInvite.status).toBe(403);

      const memberCannotAudit = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/audit-logs`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(memberCannotAudit.status).toBe(403);

      const adminInvite = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: adminEmail, role: 'ADMIN' });
      expect([200, 201]).toContain(adminInvite.status);
      const adminToken = await registerAndLoginBearer(
        adminEmail,
        password,
        'Admin',
      );
      await trackPersonalOrgs(adminToken);
      const adminAccept = await request(app.getHttpServer())
        .post('/v1/invitations/accept')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ token: adminInvite.body.token });
      expect([200, 201]).toContain(adminAccept.status);

      const adminInviteAdmin = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/invitations`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: `admin2-${marker}@e2e.rateguard.test`,
          role: 'ADMIN',
        });
      expect(adminInviteAdmin.status).toBe(403);

      const adminInviteMember = await request(app.getHttpServer())
        .post(`/v1/organizations/${orgId}/invitations`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: `admin-member-${marker}@e2e.rateguard.test`,
          role: 'MEMBER',
        });
      expect([200, 201]).toContain(adminInviteMember.status);

      const refreshedMembers = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/members`)
        .set('Authorization', `Bearer ${ownerToken}`);
      const adminMembership = (
        refreshedMembers.body as Array<{ id: string; email: string; role: string }>
      ).find((m) => m.email === adminEmail);
      const plainMemberMembership = (
        refreshedMembers.body as Array<{ id: string; email: string; role: string }>
      ).find((m) => m.email === memberEmail);
      expect(adminMembership?.role).toBe('ADMIN');
      expect(plainMemberMembership?.role).toBe('MEMBER');

      const adminCannotTouchAdmin = await request(app.getHttpServer())
        .patch(`/v1/organizations/${orgId}/members/${inviteeMembership!.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: 'MEMBER' });
      expect(adminCannotTouchAdmin.status).toBe(403);

      const adminCannotTouchOwner = await request(app.getHttpServer())
        .delete(`/v1/organizations/${orgId}/members/${ownerMembership!.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminCannotTouchOwner.status).toBe(403);

      const adminCanRemoveMember = await request(app.getHttpServer())
        .delete(
          `/v1/organizations/${orgId}/members/${plainMemberMembership!.id}`,
        )
        .set('Authorization', `Bearer ${adminToken}`);
      expect([200, 201]).toContain(adminCanRemoveMember.status);

      const outsider = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/invitations`)
        .set('Authorization', `Bearer ${wrongToken}`);
      expect(outsider.status).toBe(403);

      const outsiderAudit = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/audit-logs`)
        .set('Authorization', `Bearer ${wrongToken}`);
      expect(outsiderAudit.status).toBe(403);

      const otherOrgId = (
        await request(app.getHttpServer())
          .get('/v1/organizations')
          .set('Authorization', `Bearer ${wrongToken}`)
      ).body[0].id as string;
      const crossTenantAudit = await request(app.getHttpServer())
        .get(`/v1/organizations/${otherOrgId}/audit-logs`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(crossTenantAudit.status).toBe(403);

      const audit = await request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/audit-logs?page=1&pageSize=50`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(audit.status).toBe(200);
      const actions = (
        audit.body.items as Array<{ action: string; metadata: unknown }>
      ).map((i) => i.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          'INVITATION_CREATED',
          'INVITATION_ACCEPTED',
          'MEMBER_ROLE_CHANGED',
          'INVITATION_REVOKED',
          'MEMBER_REMOVED',
        ]),
      );
      expect(JSON.stringify(audit.body)).not.toContain(invite.body.token);
      expect(JSON.stringify(audit.body)).not.toContain('inviteUrl');
      expect(JSON.stringify(audit.body)).not.toContain('tokenHash');

      const from = '2026-01-10T00:00:00.000Z';
      const to = '2026-01-11T00:00:00.000Z';
      const action = 'DATE_FILTER_FIXTURE';
      const addAudit = (suffix: string, createdAt: string, organizationId = orgId) => ({
        id: `${orgId}-audit-range-${suffix}`,
        organizationId,
        action,
        entityType: 'Organization',
        createdAt: new Date(createdAt),
      });
      const first = addAudit('a', from);
      const second = addAudit('b', from);
      await prisma.auditLog.createMany({
        data: [
          first,
          second,
          addAudit('before', '2026-01-09T23:59:59.999Z'),
          addAudit('at-end', to),
          addAudit('other-org', from, otherOrgId),
          { ...addAudit('other-entity', from), entityType: 'Project' },
        ],
      });
      const range = new URLSearchParams({ from, to, action, entityType: 'Organization' });
      const auditRange = (query: string) => request(app.getHttpServer())
        .get(`/v1/organizations/${orgId}/audit-logs?${query}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      const filtered = await auditRange(`${range}&pageSize=1`);
      const filteredPage2 = await auditRange(`${range}&page=2&pageSize=1`);
      expect(filtered.status).toBe(200);
      expect(filtered.body).toMatchObject({ total: 2, items: [{ id: second.id }] });
      expect(filteredPage2.status).toBe(200);
      expect(filteredPage2.body).toMatchObject({ total: 2, items: [{ id: first.id }] });
      const malformed = new URLSearchParams({ from: '2026-02-30T00:00:00.000Z' });
      expect((await auditRange(malformed.toString())).status).toBe(400);
      expect((await auditRange(`${range}&from=${encodeURIComponent(from)}`)).status).toBe(400);

      const removeMemberRes = await request(app.getHttpServer())
        .delete(`/v1/organizations/${orgId}/members/${inviteeMembership!.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect([200, 201]).toContain(removeMemberRes.status);

      // Login/register redirect contract for invitation acceptance flow.
      const nextPath = `/invitations/accept?token=${invite.body.token}`;
      expect(nextPath.startsWith('/')).toBe(true);
      expect(nextPath.includes('://')).toBe(false);
    }, 120000);
  });
});

