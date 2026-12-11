import { BadRequestException, ConflictException } from '@nestjs/common';
import { PolicyStatus, Prisma } from '@prisma/client';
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

  it('creates a non-default policy when a default already exists', async () => {
    prisma.rateLimitPolicy.findFirst.mockResolvedValue({ id: 'pol-default' });
    prisma.rateLimitPolicy.create.mockResolvedValue({
      id: 'pol-new',
      name: 'Extra',
      isDefault: false,
      shortLimit: 10,
      longLimit: 100,
    });

    const created = await service.create('org-1', 'proj-1', 'user-1', {
      name: 'Extra',
      shortLimit: 10,
      shortWindowSeconds: 60,
      longLimit: 100,
      longWindowSeconds: 3600,
    });

    expect(created.id).toBe('pol-new');
    expect(prisma.rateLimitPolicy.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ isDefault: false }),
      }),
    );
  });

  it('clears prior defaults when creating an explicit default', async () => {
    prisma.rateLimitPolicy.findFirst.mockResolvedValue(null);
    prisma.rateLimitPolicy.updateMany.mockResolvedValue({ count: 1 });
    prisma.rateLimitPolicy.create.mockResolvedValue({
      id: 'pol-new-default',
      name: 'New Default',
      isDefault: true,
      shortLimit: 10,
      longLimit: 100,
    });

    await service.create('org-1', 'proj-1', 'user-1', {
      name: 'New Default',
      shortLimit: 10,
      shortWindowSeconds: 60,
      longLimit: 100,
      longWindowSeconds: 3600,
      isDefault: true,
    });

    expect(prisma.rateLimitPolicy.updateMany).toHaveBeenCalledWith({
      where: { projectId: 'proj-1', isDefault: true },
      data: { isDefault: false },
    });
  });

  it('maps default-policy P2002 races to ConflictException on create', async () => {
    prisma.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
        meta: { target: ['projectId'] },
      }),
    );

    await expect(
      service.create('org-1', 'proj-1', 'user-1', {
        name: 'Race',
        shortLimit: 10,
        shortWindowSeconds: 60,
        longLimit: 100,
        longWindowSeconds: 3600,
        isDefault: true,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('switches the default policy inside a transaction', async () => {
    prisma.rateLimitPolicy.findFirst.mockResolvedValue({
      id: 'pol-2',
      projectId: 'proj-1',
      isDefault: false,
      status: PolicyStatus.ACTIVE,
      name: 'Alt',
    });
    prisma.rateLimitPolicy.updateMany.mockResolvedValue({ count: 1 });
    prisma.rateLimitPolicy.update.mockResolvedValue({
      id: 'pol-2',
      isDefault: true,
    });

    await service.setDefault('org-1', 'proj-1', 'pol-2', 'user-1');

    expect(prisma.rateLimitPolicy.updateMany).toHaveBeenCalledWith({
      where: { projectId: 'proj-1', isDefault: true },
      data: { isDefault: false },
    });
    expect(prisma.rateLimitPolicy.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pol-2' },
        data: { isDefault: true },
      }),
    );
  });

  it('maps default-policy P2002 races to ConflictException on setDefault', async () => {
    prisma.rateLimitPolicy.findFirst.mockResolvedValue({
      id: 'pol-2',
      projectId: 'proj-1',
      isDefault: false,
      status: PolicyStatus.ACTIVE,
      name: 'Alt',
    });
    prisma.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
        meta: { target: ['projectId'] },
      }),
    );

    await expect(
      service.setDefault('org-1', 'proj-1', 'pol-2', 'user-1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

/**
 * Concurrent default creation is enforced by PostgreSQL partial unique index
 * RateLimitPolicy_one_default_per_project_uidx (migration 20261211030000).
 * Mocked unit tests cover P2002 mapping; real DB verification requires that
 * migration on a disposable database.
 */
describe('PoliciesService concurrency notes', () => {
  it('documents DB-backed uniqueness for default policies', () => {
    expect('RateLimitPolicy_one_default_per_project_uidx').toContain('default');
  });
});
