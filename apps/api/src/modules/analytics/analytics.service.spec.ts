import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { PrismaService } from '../../prisma/prisma.service';
import { resetAnalyticsSchemaCacheForTests } from './analytics-schema';
import { ANALYTICS_EXPORT_MAX_ROWS } from './analytics-export.util';

describe('AnalyticsService', () => {
  beforeEach(() => {
    resetAnalyticsSchemaCacheForTests();
  });

  it.each([
    [undefined, undefined],
    ['2xx', { gte: 200, lt: 300 }],
    ['4xx', { gte: 400, lt: 500 }],
    ['5xx', { gte: 500, lt: 600 }],
    ['429', 429],
  ])('applies activity status %s to the count and paginated rows', async (status, statusCode) => {
    const count = jest.fn().mockResolvedValue(45);
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
      project: { findFirst: jest.fn().mockResolvedValue({ id: 'proj' }) },
      gatewayRequestEvent: { count, findMany },
    };
    const service = new AnalyticsService(prisma as unknown as PrismaService);
    const range = { from: new Date('2026-01-01'), to: new Date('2026-01-02') };
    const result = await service.recentActivity('org', 'proj', range, 2, 20, status);
    const where = count.mock.calls[0][0].where;
    expect(where).toMatchObject({ projectId: 'proj', createdAt: { gte: range.from, lte: range.to } });
    expect(where.statusCode).toEqual(statusCode);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where,
      skip: 20,
      take: 20,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    }));
    expect(result).toMatchObject({ total: 45, page: 2, pageSize: 20 });
  });

  it('rejects unknown activity status filters', async () => {
    const prisma = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
      project: { findFirst: jest.fn().mockResolvedValue({ id: 'proj' }) },
    };
    const service = new AnalyticsService(prisma as unknown as PrismaService);
    await expect(service.recentActivity('org', 'proj', service.parseRange({}), 1, 20, 'unknown'))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('parses preset and custom ranges', () => {
    const service = new AnalyticsService({} as PrismaService);
    const day = service.parseRange({ range: '24h' });
    expect(day.to.getTime() - day.from.getTime()).toBeGreaterThan(
      23 * 3600 * 1000,
    );

    const custom = service.parseRange({
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-02T00:00:00.000Z',
    });
    expect(custom.from.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('rejects invalid analytics dates with BadRequestException', () => {
    const service = new AnalyticsService({} as PrismaService);
    expect(() => service.parseRange({ to: 'not-a-date' })).toThrow(
      BadRequestException,
    );
    expect(() =>
      service.parseRange({
        from: 'nope',
        to: '2026-01-02T00:00:00.000Z',
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      service.parseRange({
        from: '2026-01-03T00:00:00.000Z',
        to: '2026-01-02T00:00:00.000Z',
      }),
    ).toThrow(BadRequestException);
    try {
      service.parseRange({ to: 'not-a-date' });
      throw new Error('expected throw');
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toEqual(
        expect.objectContaining({
          message: 'Invalid to date',
          statusCode: 400,
        }),
      );
    }
  });

  it('accepts missing optional range params and equal from/to boundaries', () => {
    const service = new AnalyticsService({} as PrismaService);
    const defaults = service.parseRange({});
    expect(defaults.to.getTime() - defaults.from.getTime()).toBeGreaterThan(
      23 * 3600 * 1000,
    );

    const week = service.parseRange({ range: '7d' });
    expect(week.to.getTime() - week.from.getTime()).toBeGreaterThan(
      6 * 24 * 3600 * 1000,
    );

    const equal = service.parseRange({
      from: '2026-01-02T00:00:00.000Z',
      to: '2026-01-02T00:00:00.000Z',
    });
    expect(equal.from.toISOString()).toBe('2026-01-02T00:00:00.000Z');
    expect(equal.to.toISOString()).toBe('2026-01-02T00:00:00.000Z');
  });

  it('accepts only csv or json export formats', () => {
    const service = new AnalyticsService({} as PrismaService);
    expect(service.parseExportFormat('csv')).toBe('csv');
    expect(service.parseExportFormat('JSON')).toBe('json');
    expect(() => service.parseExportFormat('xml')).toThrow(BadRequestException);
  });

  it('rejects analytics queries when schema is missing', async () => {
    const prisma = {
      $queryRawUnsafe: jest
        .fn()
        .mockRejectedValue(
          new Error('relation "GatewayRequestEvent" does not exist'),
        ),
      project: { findFirst: jest.fn() },
    };
    const service = new AnalyticsService(prisma as unknown as PrismaService);
    await expect(
      service.overview('org', 'proj', {
        from: new Date(Date.now() - 3600_000),
        to: new Date(),
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('aggregates overview totals from known event counts', async () => {
    const prisma = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
      project: {
        findFirst: jest.fn().mockResolvedValue({ id: 'proj' }),
      },
      gatewayRequestEvent: {
        count: jest
          .fn()
          .mockResolvedValueOnce(10) // total
          .mockResolvedValueOnce(7) // success
          .mockResolvedValueOnce(1) // rate limited
          .mockResolvedValueOnce(1) // upstream
          .mockResolvedValueOnce(1) // auth
          .mockResolvedValueOnce(0), // gateway
        aggregate: jest.fn().mockResolvedValue({ _avg: { latencyMs: 42.6 } }),
      },
    };
    const service = new AnalyticsService(prisma as unknown as PrismaService);
    const result = await service.overview('org', 'proj', {
      from: new Date('2026-01-01T00:00:00.000Z'),
      to: new Date('2026-01-02T00:00:00.000Z'),
    });
    expect(result.totals).toEqual({
      requests: 10,
      successful: 7,
      failed: 3,
      rateLimited: 1,
      upstreamErrors: 1,
      clientAuthErrors: 1,
      gatewayErrors: 0,
      averageLatencyMs: 43,
    });
  });

  it('exports JSON with summary metadata and empty items', async () => {
    const prisma = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
      project: {
        findFirst: jest.fn().mockResolvedValue({ id: 'proj' }),
      },
      gatewayRequestEvent: {
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
        aggregate: jest.fn().mockResolvedValue({ _avg: { latencyMs: null } }),
      },
    };
    const service = new AnalyticsService(prisma as unknown as PrismaService);
    const result = await service.exportEvents(
      'org',
      'proj',
      {
        from: new Date('2026-01-01T00:00:00.000Z'),
        to: new Date('2026-01-02T00:00:00.000Z'),
      },
      'json',
    );
    expect(result.format).toBe('json');
    expect(result.truncated).toBe(false);
    expect(result.returned).toBe(0);
    if (result.format === 'json') {
      expect(result.body.meta.maxRows).toBe(ANALYTICS_EXPORT_MAX_ROWS);
      expect(result.body.items).toEqual([]);
      expect(result.body.summary.requests).toBe(0);
      expect(JSON.stringify(result.body)).not.toMatch(
        /rawKey|password|tokenHash|SMTP_PASS/i,
      );
    }
  });

  it('truncates CSV export at the documented max row limit', async () => {
    const event = {
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      category: 'SUCCESS',
      method: 'GET',
      path: '/ok',
      statusCode: 200,
      latencyMs: 5,
      rateLimited: false,
      upstreamSlug: null,
      apiKey: { name: 'k', keyPrefix: 'rg_' },
      upstream: null,
    };
    const prisma = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
      project: {
        findFirst: jest.fn().mockResolvedValue({ id: 'proj' }),
      },
      gatewayRequestEvent: {
        count: jest
          .fn()
          .mockResolvedValueOnce(ANALYTICS_EXPORT_MAX_ROWS + 10)
          .mockResolvedValue(ANALYTICS_EXPORT_MAX_ROWS + 10),
        findMany: jest
          .fn()
          .mockResolvedValue(
            Array.from({ length: ANALYTICS_EXPORT_MAX_ROWS }, () => event),
          ),
        aggregate: jest.fn().mockResolvedValue({ _avg: { latencyMs: 5 } }),
      },
    };
    const service = new AnalyticsService(prisma as unknown as PrismaService);
    const result = await service.exportEvents(
      'org',
      'proj',
      {
        from: new Date('2026-01-01T00:00:00.000Z'),
        to: new Date('2026-01-02T00:00:00.000Z'),
      },
      'csv',
    );
    expect(result.format).toBe('csv');
    expect(result.truncated).toBe(true);
    expect(result.returned).toBe(ANALYTICS_EXPORT_MAX_ROWS);
    expect(prisma.gatewayRequestEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: ANALYTICS_EXPORT_MAX_ROWS }),
    );
    if (result.format === 'csv') {
      expect(result.body.startsWith('\uFEFF')).toBe(true);
      expect(result.contentType).toContain('text/csv');
    }
  });

  function readyPrisma(overrides: Record<string, unknown> = {}) {
    return {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
      $queryRaw: jest.fn(),
      project: {
        findFirst: jest.fn().mockResolvedValue({ id: 'proj' }),
      },
      ...overrides,
    };
  }

  const range = {
    from: new Date('2026-01-01T00:00:00.000Z'),
    to: new Date('2026-01-02T00:00:00.000Z'),
  };

  it('returns rounded latency percentiles from SQL aggregates', async () => {
    const prisma = readyPrisma({
      $queryRaw: jest.fn().mockResolvedValue([
        {
          samples: 5n,
          avg_ms: 42.6,
          p50_ms: 40.2,
          p95_ms: 90.4,
          p99_ms: 99.9,
          min_ms: 10,
          max_ms: 100,
        },
      ]),
    });
    const service = new AnalyticsService(prisma as unknown as PrismaService);
    const result = await service.latency('org', 'proj', range);
    expect(result).toEqual({
      range: {
        from: range.from.toISOString(),
        to: range.to.toISOString(),
      },
      samples: 5,
      averageMs: 43,
      p50Ms: 40,
      p95Ms: 90,
      p99Ms: 100,
      minMs: 10,
      maxMs: 100,
    });
  });

  it('returns null latency metrics for empty datasets', async () => {
    const prisma = readyPrisma({
      $queryRaw: jest.fn().mockResolvedValue([
        {
          samples: 0n,
          avg_ms: null,
          p50_ms: null,
          p95_ms: null,
          p99_ms: null,
          min_ms: null,
          max_ms: null,
        },
      ]),
    });
    const service = new AnalyticsService(prisma as unknown as PrismaService);
    const result = await service.latency('org', 'proj', range);
    expect(result.samples).toBe(0);
    expect(result.averageMs).toBeNull();
    expect(result.p50Ms).toBeNull();
    expect(result.p95Ms).toBeNull();
    expect(result.p99Ms).toBeNull();
    expect(result.minMs).toBeNull();
    expect(result.maxMs).toBeNull();
  });

  it('maps latency trend buckets without inventing samples', async () => {
    const prisma = readyPrisma({
      $queryRaw: jest.fn().mockResolvedValue([
        {
          bucket: new Date('2026-01-01T12:00:00.000Z'),
          samples: 2n,
          avg_ms: 20.4,
          p50_ms: 18,
          p95_ms: 30,
          p99_ms: 32,
        },
        {
          bucket: new Date('2026-01-01T13:00:00.000Z'),
          samples: 0n,
          avg_ms: null,
          p50_ms: null,
          p95_ms: null,
          p99_ms: null,
        },
      ]),
    });
    const service = new AnalyticsService(prisma as unknown as PrismaService);
    const result = await service.latencyTrend('org', 'proj', range);
    expect(result.bucketHours).toBe(1);
    expect(result.points).toEqual([
      {
        timestamp: '2026-01-01T12:00:00.000Z',
        samples: 2,
        averageMs: 20,
        p50Ms: 18,
        p95Ms: 30,
        p99Ms: 32,
      },
      {
        timestamp: '2026-01-01T13:00:00.000Z',
        samples: 0,
        averageMs: null,
        p50Ms: null,
        p95Ms: null,
        p99Ms: null,
      },
    ]);
  });

  it('maps endpoint page rows and independent summary from one statement', async () => {
    const row = {
      method: 'GET', path: '/page-item', total: 10, successful: 8,
      failed: 2, rate_limited: 1, avg_ms: 12.2, p95_ms: 40.6,
    };
    const queryRaw = jest.fn().mockResolvedValue([{
      total: 2n,
      items: [row],
      most_requested: { ...row, path: '/leader', total: 12, avg_ms: 0, p95_ms: null },
    }]);
    const prisma = readyPrisma({ $queryRaw: queryRaw });
    const service = new AnalyticsService(prisma as unknown as PrismaService);
    const result = await service.endpoints('org', 'proj', range, 2, 1, 'p95');
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(queryRaw.mock.calls[0][0].text).toContain('p95_ms DESC NULLS LAST');
    expect(result).toMatchObject({
      total: 2, page: 2, pageSize: 1,
      items: [{
        method: 'GET', path: '/page-item', total: 10, successful: 8,
        failed: 2, rateLimited: 1, averageLatencyMs: 12, p95LatencyMs: 41,
      }],
      mostRequestedEndpoint: { path: '/leader', total: 12, averageLatencyMs: 0, p95LatencyMs: null },
    });
  });

  it('rejects unsupported endpoint sorting', async () => {
    const queryRaw = jest.fn();
    const prisma = readyPrisma({ $queryRaw: queryRaw });
    const service = new AnalyticsService(prisma as unknown as PrismaService);
    await expect(service.endpoints('org', 'proj', range, 1, 20, 'latency'))
      .rejects.toThrow(BadRequestException);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('rejects invalid pagination query parameters', () => {
    const service = new AnalyticsService({} as PrismaService);
    expect(() => service.parsePage(0)).toThrow(BadRequestException);
    expect(() => service.parsePage(1.5)).toThrow(BadRequestException);
    expect(() => service.parsePageSize(0)).toThrow(BadRequestException);
    expect(service.parsePageSize(250)).toBe(100);
  });

  it('isolates analytics to the requested organization project', async () => {
    const prisma = readyPrisma({
      project: { findFirst: jest.fn().mockResolvedValue(null) },
      $queryRaw: jest.fn(),
    });
    const service = new AnalyticsService(prisma as unknown as PrismaService);
    await expect(service.latency('org-a', 'proj-b', range)).rejects.toThrow(
      'Project not found',
    );
    expect(prisma.project.findFirst).toHaveBeenCalledWith({
      where: { id: 'proj-b', organizationId: 'org-a' },
      select: { id: true },
    });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});
