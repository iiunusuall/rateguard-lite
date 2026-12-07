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

  it('parses preset and custom ranges', () => {
    const service = new AnalyticsService({} as PrismaService);
    const day = service.parseRange({ range: '24h' });
    expect(day.to.getTime() - day.from.getTime()).toBeGreaterThan(23 * 3600 * 1000);

    const custom = service.parseRange({
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-02T00:00:00.000Z',
    });
    expect(custom.from.toISOString()).toBe('2026-01-01T00:00:00.000Z');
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
        .mockRejectedValue(new Error('relation "GatewayRequestEvent" does not exist')),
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
        findMany: jest.fn().mockResolvedValue(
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
});
