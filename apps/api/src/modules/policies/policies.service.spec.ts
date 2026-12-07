import { BadRequestException, ConflictException } from '@nestjs/common';
import { PolicyStatus } from '@prisma/client';
import { PoliciesService } from './policies.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { resetAdvancedRateLimitSchemaCacheForTests } from '../rate-limit/advanced-schema';

describe('PoliciesService', () => {
  let service: PoliciesService;
  let prisma: {
    project: { findFirst: jest.Mock };
    rateLimitPolicy: {
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
      delete: jest.Mock;
      findMany: jest.Mock;
    };
    apiKey: { count: jest.Mock; updateMany: jest.Mock };
    $transaction: jest.Mock;
    $queryRawUnsafe: jest.Mock;
  };
  let audit: { write: jest.Mock };

  beforeEach(() => {
    resetAdvancedRateLimitSchemaCacheForTests();
    prisma = {
      project: { findFirst: jest.fn().mockResolvedValue({ id: 'proj-1' }) },
      rateLimitPolicy: {
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
        findMany: jest.fn(),
      },
      apiKey: {
        count: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
      // Phase 7 columns absent → dual-window select path.
      $queryRawUnsafe: jest
        .fn()
        .mockRejectedValue(new Error('column "extraWindows" does not exist')),
    };
    audit = { write: jest.fn().mockResolvedValue({}) };
    service = new PoliciesService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
  });

  it('rejects long window shorter than short window', async () => {
    await expect(
      service.create('org-1', 'proj-1', 'user-1', {
        name: 'Strict',
        shortLimit: 10,
        shortWindowSeconds: 120,
        longLimit: 100,
        longWindowSeconds: 60,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks deleting the default policy', async () => {
    prisma.rateLimitPolicy.findFirst.mockResolvedValue({
      id: 'pol-1',
      projectId: 'proj-1',
      isDefault: true,
      status: PolicyStatus.ACTIVE,
      name: 'Default',
    });

    await expect(
      service.remove('org-1', 'proj-1', 'pol-1', 'user-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks deleting a policy still bound to API keys', async () => {
    prisma.rateLimitPolicy.findFirst.mockResolvedValue({
      id: 'pol-2',
      projectId: 'proj-1',
      isDefault: false,
      status: PolicyStatus.ACTIVE,
      name: 'Burst',
    });
    prisma.apiKey.count.mockResolvedValue(2);

    await expect(
      service.remove('org-1', 'proj-1', 'pol-2', 'user-1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('blocks deactivating the default policy', async () => {
    prisma.rateLimitPolicy.findFirst.mockResolvedValue({
      id: 'pol-1',
      projectId: 'proj-1',
      isDefault: true,
      status: PolicyStatus.ACTIVE,
      name: 'Default',
    });

    await expect(
      service.deactivate('org-1', 'proj-1', 'pol-1', 'user-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('activates and deactivates a non-default policy', async () => {
    prisma.rateLimitPolicy.findFirst.mockResolvedValue({
      id: 'pol-2',
      projectId: 'proj-1',
      isDefault: false,
      status: PolicyStatus.ACTIVE,
      name: 'Burst',
    });
    prisma.rateLimitPolicy.update
      .mockResolvedValueOnce({
        id: 'pol-2',
        status: PolicyStatus.INACTIVE,
        isDefault: false,
      })
      .mockResolvedValueOnce({
        id: 'pol-2',
        status: PolicyStatus.ACTIVE,
        isDefault: false,
      });

    const deactivated = await service.deactivate(
      'org-1',
      'proj-1',
      'pol-2',
      'user-1',
    );
    expect(deactivated.status).toBe(PolicyStatus.INACTIVE);

    const activated = await service.activate(
      'org-1',
      'proj-1',
      'pol-2',
      'user-1',
    );
    expect(activated.status).toBe(PolicyStatus.ACTIVE);
  });
});
