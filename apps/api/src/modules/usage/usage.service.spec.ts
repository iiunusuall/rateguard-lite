import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiKeyStatus } from '@prisma/client';
import { UsageService } from './usage.service';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { RateLimitService } from '../rate-limit/rate-limit.service';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { resetAdvancedRateLimitSchemaCacheForTests } from '../rate-limit/advanced-schema';

describe('UsageService', () => {
  beforeEach(() => {
    resetAdvancedRateLimitSchemaCacheForTests();
  });

  function buildService(overrides?: {
    peek?: jest.Mock;
    findOwned?: jest.Mock;
    prisma?: Partial<PrismaService>;
    redisHealthy?: boolean;
  }) {
    const peek =
      overrides?.peek ??
      jest.fn().mockResolvedValue({
        policyId: 'pol-1',
        source: 'api_key_policy',
        shortWindowSeconds: 60,
        longWindowSeconds: 86400,
        minuteLimit: 60,
        dayLimit: 10000,
        minuteUsed: 10,
        minuteRemaining: 50,
        dayUsed: 100,
        dayRemaining: 9900,
        windows: [
          {
            id: 'short',
            limit: 60,
            used: 10,
            remaining: 50,
            windowSeconds: 60,
            resetSeconds: 30,
          },
          {
            id: 'long',
            limit: 10000,
            used: 100,
            remaining: 9900,
            windowSeconds: 86400,
            resetSeconds: 1000,
          },
          {
            id: 'quota',
            limit: 1000,
            used: 900,
            remaining: 100,
            windowSeconds: 86400,
            resetSeconds: 1000,
          },
        ],
        primaryLimit: 60,
        primaryRemaining: 50,
        primaryResetSeconds: 30,
      });

    const apiKeysService = {
      findOwnedEntity:
        overrides?.findOwned ??
        jest.fn().mockResolvedValue({
          id: 'key-1',
          status: ApiKeyStatus.ACTIVE,
          keyPrefix: 'rg_live_abcd',
          lastUsedAt: null,
          policyId: 'pol-1',
          projectId: 'proj-1',
          userId: 'user-1',
        }),
    };

    const prisma = {
      $queryRawUnsafe: jest
        .fn()
        .mockRejectedValue(new Error('column "extraWindows" does not exist')),
      project: {
        findFirst: jest.fn().mockResolvedValue({ id: 'proj-1' }),
      },
      apiKey: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'key-1',
            userId: 'user-1',
            projectId: 'proj-1',
            policyId: 'pol-1',
            name: 'demo',
            keyPrefix: 'rg_live_abcd',
            keyHash: 'hash',
            status: ApiKeyStatus.ACTIVE,
            requestsPerMinute: 60,
            requestsPerDay: 10000,
            expiresAt: null,
            lastUsedAt: null,
            revokedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]),
      },
      ...(overrides?.prisma ?? {}),
    };

    const redis = {
      isHealthy: jest.fn().mockResolvedValue(overrides?.redisHealthy ?? true),
    };

    const service = new UsageService(
      apiKeysService as unknown as ApiKeysService,
      { peek } as unknown as RateLimitService,
      prisma as unknown as PrismaService,
      redis as unknown as RedisService,
    );

    return { service, peek, apiKeysService, prisma, redis };
  }

  it('preserves legacy usage fields and adds windows', async () => {
    const { service, peek, redis } = buildService();
    const result = await service.getUsage('user-1', 'key-1');
    expect(redis.isHealthy).toHaveBeenCalled();
    expect(peek).toHaveBeenCalled();
    expect(result.redisAvailable).toBe(true);
    expect(result.current.minuteUsed).toBe(10);
    expect(result.limits.shortLimit).toBe(60);
    expect(result.windows).toHaveLength(3);
    expect(result.keyPrefix).toBe('rg_live_abcd');
    expect(JSON.stringify(result)).not.toMatch(/rg_live_[A-Za-z0-9]{20,}/);
  });

  it('rejects per-key usage with 503 when Redis is unavailable', async () => {
    const { service, peek } = buildService({ redisHealthy: false });
    await expect(service.getUsage('user-1', 'key-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(peek).not.toHaveBeenCalled();
  });

  it('rejects invalid overview pagination', () => {
    const { service } = buildService();
    expect(() => service.parsePage(0)).toThrow(BadRequestException);
    expect(() => service.parsePageSize(0)).toThrow(BadRequestException);
    expect(service.parsePageSize(999)).toBe(50);
  });

  it('returns redisAvailable=false without fabricating usage zeros', async () => {
    const { service, peek } = buildService({ redisHealthy: false });
    const result = await service.getProjectOverview('org-1', 'proj-1');
    expect(result.redisAvailable).toBe(false);
    expect(result.items).toEqual([]);
    expect(peek).not.toHaveBeenCalled();
  });

  it('isolates overview to organization project ownership', async () => {
    const { service, prisma } = buildService({
      prisma: {
        project: { findFirst: jest.fn().mockResolvedValue(null) },
      } as never,
    });
    await expect(
      service.getProjectOverview('org-a', 'proj-b'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.project.findFirst).toHaveBeenCalledWith({
      where: { id: 'proj-b', organizationId: 'org-a' },
      select: { id: true },
    });
  });

  it('marks keys approaching quota as approaching without summing mixed periods', async () => {
    const { service } = buildService();
    const result = await service.getProjectOverview('org-1', 'proj-1');
    expect(result.summary.keysApproaching).toBe(1);
    expect(result.items[0].state).toBe('approaching');
    expect(result.summary.sharedQuotaPeriodSeconds).toBe(86400);
    expect(result.summary.totalConfiguredQuota).toBe(1000);
    expect(JSON.stringify(result)).not.toContain('keyHash');
  });
});
