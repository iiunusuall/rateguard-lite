import { GatewayEventCategory } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { AnalyticsCollector } from './analytics.collector';
import { PrismaService } from '../../prisma/prisma.service';
import { resetAnalyticsSchemaCacheForTests } from './analytics-schema';

describe('AnalyticsCollector', () => {
  beforeEach(() => {
    resetAnalyticsSchemaCacheForTests();
  });

  it('normalizes paths and strips query strings', () => {
    const collector = new AnalyticsCollector(
      {} as PrismaService,
      { get: jest.fn() } as unknown as ConfigService,
    );
    expect(collector.normalizePath('/v1/gateway/x?token=secret')).toBe(
      '/v1/gateway/x',
    );
    expect(collector.normalizePath('foo//bar')).toBe('/foo/bar');
  });

  it('categorizes status codes correctly', () => {
    const collector = new AnalyticsCollector(
      {} as PrismaService,
      { get: jest.fn() } as unknown as ConfigService,
    );
    expect(collector.categorizeStatus(200)).toBe(GatewayEventCategory.SUCCESS);
    expect(collector.categorizeStatus(401)).toBe(
      GatewayEventCategory.CLIENT_AUTH,
    );
    expect(collector.categorizeStatus(429, true)).toBe(
      GatewayEventCategory.RATE_LIMITED,
    );
    expect(collector.categorizeStatus(504)).toBe(
      GatewayEventCategory.UPSTREAM_ERROR,
    );
    expect(collector.categorizeStatus(404)).toBe(
      GatewayEventCategory.GATEWAY_ERROR,
    );
    expect(collector.categorizeProxiedStatus(200)).toBe(
      GatewayEventCategory.SUCCESS,
    );
    expect(collector.categorizeProxiedStatus(404)).toBe(
      GatewayEventCategory.UPSTREAM_ERROR,
    );
    expect(collector.categorizeProxiedStatus(429)).toBe(
      GatewayEventCategory.UPSTREAM_ERROR,
    );
    expect(collector.categorizeProxiedStatus(500)).toBe(
      GatewayEventCategory.UPSTREAM_ERROR,
    );
  });

  it('best-effort records without throwing when schema is missing', async () => {
    const prisma = {
      $queryRawUnsafe: jest
        .fn()
        .mockRejectedValue(new Error('relation "GatewayRequestEvent" does not exist')),
      gatewayRequestEvent: {
        create: jest.fn(),
        deleteMany: jest.fn(),
      },
    };
    const collector = new AnalyticsCollector(
      prisma as unknown as PrismaService,
      { get: jest.fn().mockReturnValue(90) } as unknown as ConfigService,
    );

    expect(() =>
      collector.record({
        projectId: 'proj-1',
        method: 'GET',
        path: '/echo',
        statusCode: 200,
        category: GatewayEventCategory.SUCCESS,
      }),
    ).not.toThrow();

    await new Promise((r) => setTimeout(r, 20));
    expect(prisma.gatewayRequestEvent.create).not.toHaveBeenCalled();
  });
});
