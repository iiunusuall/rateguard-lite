import { ApiKey, ApiKeyStatus } from '@prisma/client';
import { ApiKeysService } from './api-keys.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { resetPolicySchemaCacheForTests } from '../policies/policy-schema';

describe('ApiKeysService.touchLastUsed', () => {
  let service: ApiKeysService;
  let prisma: {
    apiKey: { update: jest.Mock };
    $queryRawUnsafe: jest.Mock;
  };

  const baseKey: ApiKey = {
    id: 'key-1',
    userId: 'user-1',
    projectId: 'project-1',
    policyId: null,
    name: 'test',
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
  };

  beforeEach(() => {
    resetPolicySchemaCacheForTests();
    prisma = {
      apiKey: {
        update: jest.fn().mockResolvedValue({
          ...baseKey,
          lastUsedAt: new Date(),
        }),
      },
      $queryRawUnsafe: jest
        .fn()
        .mockRejectedValue(new Error('relation "RateLimitPolicy" does not exist')),
    };
    service = new ApiKeysService(
      prisma as unknown as PrismaService,
      { write: jest.fn() } as unknown as AuditService,
    );
  });

  it('updates when lastUsedAt is null', async () => {
    service.touchLastUsed({ ...baseKey, lastUsedAt: null });
    await Promise.resolve();
    await Promise.resolve();
    expect(prisma.apiKey.update).toHaveBeenCalledTimes(1);
  });

  it('skips update when last touch was within 60 seconds', async () => {
    service.touchLastUsed({
      ...baseKey,
      lastUsedAt: new Date(Date.now() - 10_000),
    });
    await Promise.resolve();
    expect(prisma.apiKey.update).not.toHaveBeenCalled();
  });

  it('updates when last touch was older than 60 seconds', async () => {
    service.touchLastUsed({
      ...baseKey,
      lastUsedAt: new Date(Date.now() - 61_000),
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(prisma.apiKey.update).toHaveBeenCalledTimes(1);
  });
});
