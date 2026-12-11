import { createServer, type Server } from 'http';
import {
  BadGatewayException,
  GatewayTimeoutException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiKey, ApiKeyStatus, UpstreamStatus } from '@prisma/client';
import { AddressInfo } from 'net';
import { GatewayService } from './gateway.service';
import { gatewayCircuitBreakers } from './upstream-circuit-breaker';
import { PrismaService } from '../../prisma/prisma.service';

function makeApiKey(projectId = 'proj-1'): ApiKey {
  return {
    id: 'key-1',
    userId: 'user-1',
    projectId,
    policyId: null,
    name: 'test',
    keyPrefix: 'rg_live_xxxx',
    keyHash: 'hash',
    status: ApiKeyStatus.ACTIVE,
    requestsPerMinute: 60,
    requestsPerDay: 10000,
    expiresAt: null,
    lastUsedAt: null,
    revokedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe('GatewayService', () => {
  let server: Server;
  let baseUrl: string;
  let lastRequest: {
    method?: string;
    url?: string;
    body?: string;
    headers?: Record<string, string | string[] | undefined>;
  };

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      req.on('end', () => {
        lastRequest = {
          method: req.method,
          url: req.url,
          body: Buffer.concat(chunks).toString('utf8'),
          headers: req.headers as Record<string, string | string[] | undefined>,
        };
        if (req.url?.startsWith('/slow')) {
          setTimeout(() => {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: true, slow: true }));
          }, 300);
          return;
        }
        if (req.url?.startsWith('/boom')) {
          res.destroy();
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
            path: req.url,
          }),
        );
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    gatewayCircuitBreakers.resetForTests();
  });

  function buildService(overrides?: {
    upstream?: Record<string, unknown> | null;
  }) {
    const prisma = {
      upstream: {
        findFirst: jest.fn().mockResolvedValue(
          overrides?.upstream === null
            ? null
            : {
                id: 'up-1',
                projectId: 'proj-1',
                name: 'Mock',
                slug: 'mock',
                baseUrl,
                status: UpstreamStatus.ACTIVE,
                connectTimeoutMs: 1000,
                authMethod: 'NONE',
                authSecretEnc: null,
                metadata: null,
                createdAt: new Date(),
                updatedAt: new Date(),
                ...(overrides?.upstream ?? {}),
              },
        ),
      },
    };
    const config = {
      get: jest.fn((key: string) => {
        if (key === 'gateway.allowLoopback') return true;
        if (key === 'gateway.maxBodyBytes') return 1024 * 1024;
        return undefined;
      }),
    };
    return {
      service: new GatewayService(
        prisma as unknown as PrismaService,
        config as unknown as ConfigService,
      ),
      prisma,
    };
  }

  it('forwards method, path, query, and JSON body to the upstream', async () => {
    const { service } = buildService();
    const request = {
      method: 'POST',
      url: '/v1/gateway/mock/echo?x=1',
      headers: {
        'content-type': 'application/json',
        'x-api-key': 'should-not-forward',
        authorization: 'Bearer caller-must-not-forward',
        'x-request-id': 'req-1',
      },
      body: { hello: 'world' },
    } as never;

    const result = await service.proxyRequest(
      makeApiKey(),
      'mock',
      'echo',
      request,
    );

    expect(result.status).toBe(201);
    expect(result.headers['content-type']).toContain('application/json');
    expect(result.headers.connection).toBeUndefined();
    expect(result.upstreamId).toBeTruthy();
    expect(result.upstreamSlug).toBe('mock');
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(JSON.parse(result.body.toString('utf8')).ok).toBe(true);
    expect(lastRequest.method).toBe('POST');
    expect(lastRequest.url).toBe('/echo?x=1');
    expect(lastRequest.body).toBe(JSON.stringify({ hello: 'world' }));
    expect(lastRequest.headers?.['x-api-key']).toBeUndefined();
    expect(lastRequest.headers?.authorization).toBeUndefined();
    expect(lastRequest.headers?.['x-request-id']).toBe('req-1');
  });

  it('returns 404 when upstream is missing/inactive', async () => {
    const { service } = buildService({ upstream: null });
    await expect(
      service.proxyRequest(makeApiKey(), 'missing', '', {
        method: 'GET',
        url: '/v1/gateway/missing',
        headers: {},
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('maps upstream timeouts to 504', async () => {
    const { service } = buildService({
      upstream: { connectTimeoutMs: 80, baseUrl },
    });
    await expect(
      service.proxyRequest(makeApiKey(), 'mock', 'slow', {
        method: 'GET',
        url: '/v1/gateway/mock/slow',
        headers: {},
      } as never),
    ).rejects.toBeInstanceOf(GatewayTimeoutException);
  }, 10000);

  it('maps network failures to 503', async () => {
    const { service } = buildService();
    await expect(
      service.proxyRequest(makeApiKey(), 'mock', 'boom', {
        method: 'GET',
        url: '/v1/gateway/mock/boom',
        headers: {},
      } as never),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('rejects unsafe upstream URLs even if stored', async () => {
    const { service } = buildService({
      upstream: { baseUrl: 'http://127.0.0.1:9' },
    });
    const configBlocked = {
      get: jest.fn((key: string) => {
        if (key === 'gateway.allowLoopback') return false;
        return undefined;
      }),
    };
    const blocked = new GatewayService(
      {
        upstream: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'up-unsafe',
            projectId: 'proj-1',
            name: 'Bad',
            slug: 'bad',
            baseUrl: 'http://127.0.0.1:9',
            status: UpstreamStatus.ACTIVE,
            connectTimeoutMs: 1000,
            authMethod: 'NONE',
            authSecretEnc: null,
            metadata: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          }),
        },
      } as unknown as PrismaService,
      configBlocked as unknown as ConfigService,
    );

    await expect(
      blocked.proxyRequest(makeApiKey(), 'bad', '', {
        method: 'GET',
        url: '/v1/gateway/bad',
        headers: {},
      } as never),
    ).rejects.toBeInstanceOf(BadGatewayException);

    void service;
  });
});
