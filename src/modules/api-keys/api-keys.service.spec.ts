import { ApiKey, ApiKeyStatus } from '@prisma/client';
import { ApiKeysService } from './api-keys.service';
import { PrismaService } from '../../prisma/prisma.service';

describe('ApiKeysService.touchLastUsed', () => {
  let service: ApiKeysService;
  let prisma: { apiKey: { update: jest.Mock } };

  const baseKey: ApiKey = {
    id: 'key-1',
    userId: 'user-1',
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
    prisma = {
      apiKey: {
        update: jest.fn().mockResolvedValue({}),
      },
    };
    service = new ApiKeysService(prisma as unknown as PrismaService);
  });

  it('updates when lastUsedAt is null', async () => {
    service.touchLastUsed({ ...baseKey, lastUsedAt: null });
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
    expect(prisma.apiKey.update).toHaveBeenCalledTimes(1);
  });
});
