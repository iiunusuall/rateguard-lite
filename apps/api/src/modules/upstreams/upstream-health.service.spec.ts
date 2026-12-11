import { ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  UpstreamAuthMethod,
  UpstreamHealthStatus,
  UpstreamStatus,
} from '@prisma/client';
import { UpstreamHealthService } from './upstream-health.service';
import { PrismaService } from '../../prisma/prisma.service';
import * as pinnedHttp from '../gateway/pinned-http.util';
import * as ssrf from '../gateway/ssrf.util';

jest.mock('../gateway/pinned-http.util', () => {
  const actual = jest.requireActual('../gateway/pinned-http.util');
  return {
    ...actual,
    pinnedHttpRequest: jest.fn(),
  };
});

jest.mock('../gateway/ssrf.util', () => {
  const actual = jest.requireActual('../gateway/ssrf.util');
  return {
    ...actual,
    resolveAndValidateUpstreamUrl: jest.fn(),
  };
});

describe('UpstreamHealthService', () => {
  let service: UpstreamHealthService;
  let prisma: {
    project: { findFirst: jest.Mock };
    upstream: { findFirst: jest.Mock; update: jest.Mock };
  };

  const upstreamRow = {
    id: 'up-1',
    projectId: 'proj-1',
    name: 'Mock',
    slug: 'mock',
    baseUrl: 'http://127.0.0.1:9',
    status: UpstreamStatus.ACTIVE,
    connectTimeoutMs: 2000,
    authMethod: UpstreamAuthMethod.NONE,
    authSecretEnc: null,
    authSecretHint: null,
    healthStatus: UpstreamHealthStatus.UNKNOWN,
    lastHealthCheckAt: null,
    lastHealthSuccessAt: null,
    lastHealthFailureAt: null,
    lastHealthLatencyMs: null,
    lastHealthStatusCode: null,
    lastHealthError: null,
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    UpstreamHealthService.resetInFlightForTests();
    jest.clearAllMocks();
    prisma = {
      project: { findFirst: jest.fn().mockResolvedValue({ id: 'proj-1' }) },
      upstream: {
        findFirst: jest.fn().mockResolvedValue({ ...upstreamRow }),
        update: jest.fn().mockImplementation(async ({ data }) => ({
          ...upstreamRow,
          ...data,
        })),
      },
    };
    service = new UpstreamHealthService(
      prisma as unknown as PrismaService,
      {
        get: jest.fn((key: string) => {
          if (key === 'gateway.allowLoopback') return true;
          return undefined;
        }),
      } as unknown as ConfigService,
    );

    (ssrf.resolveAndValidateUpstreamUrl as jest.Mock).mockResolvedValue({
      url: new URL('http://127.0.0.1:9/'),
      addresses: [{ address: '127.0.0.1', family: 4 }],
    });
  });

  it('marks healthy upstreams on 2xx', async () => {
    (pinnedHttp.pinnedHttpRequest as jest.Mock).mockResolvedValue({
      statusCode: 200,
      headers: {},
      body: Buffer.from('ok'),
      truncated: false,
    });

    const result = await service.probe('org-1', 'proj-1', 'up-1');
    expect(result.healthStatus).toBe(UpstreamHealthStatus.HEALTHY);
    expect(result.lastHealthStatusCode).toBe(200);
    expect(result.lastHealthError).toBeNull();
  });

  it('marks unhealthy on invalid status codes', async () => {
    (pinnedHttp.pinnedHttpRequest as jest.Mock).mockResolvedValue({
      statusCode: 503,
      headers: {},
      body: Buffer.from('down'),
      truncated: false,
    });

    const result = await service.probe('org-1', 'proj-1', 'up-1');
    expect(result.healthStatus).toBe(UpstreamHealthStatus.UNHEALTHY);
    expect(result.lastHealthStatusCode).toBe(503);
    expect(result.lastHealthError).toContain('503');
  });

  it('marks unhealthy on connection failure', async () => {
    (pinnedHttp.pinnedHttpRequest as jest.Mock).mockRejectedValue(
      new Error('connect ECONNREFUSED'),
    );

    const result = await service.probe('org-1', 'proj-1', 'up-1');
    expect(result.healthStatus).toBe(UpstreamHealthStatus.UNHEALTHY);
    expect(result.lastHealthError).toBe('Upstream health check failed');
  });

  it('marks unhealthy on timeout', async () => {
    const err = new Error('The operation was aborted');
    err.name = 'AbortError';
    (pinnedHttp.pinnedHttpRequest as jest.Mock).mockRejectedValue(err);

    const result = await service.probe('org-1', 'proj-1', 'up-1');
    expect(result.healthStatus).toBe(UpstreamHealthStatus.UNHEALTHY);
    expect(result.lastHealthError).toContain('timed out');
  });

  it('rejects SSRF targets', async () => {
    (ssrf.resolveAndValidateUpstreamUrl as jest.Mock).mockRejectedValue(
      new ssrf.UnsafeUpstreamUrlError('private'),
    );
    const result = await service.probe('org-1', 'proj-1', 'up-1');
    expect(result.healthStatus).toBe(UpstreamHealthStatus.UNHEALTHY);
    expect(result.lastHealthError).toBe('Upstream URL is not allowed');
    expect(pinnedHttp.pinnedHttpRequest).not.toHaveBeenCalled();
  });

  it('prevents concurrent duplicate probes', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    (pinnedHttp.pinnedHttpRequest as jest.Mock).mockImplementation(async () => {
      await gate;
      return {
        statusCode: 200,
        headers: {},
        body: Buffer.from('ok'),
        truncated: false,
      };
    });

    const first = service.probe('org-1', 'proj-1', 'up-1');
    await expect(service.probe('org-1', 'proj-1', 'up-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    release();
    await first;
  });

  it('rejects unknown upstreams', async () => {
    prisma.upstream.findFirst.mockResolvedValue(null);
    await expect(
      service.probe('org-1', 'proj-1', 'missing'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
