import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ApiKey, ApiKeyStatus, OrgRole } from '@prisma/client';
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
        .mockRejectedValue(
          new Error('relation "RateLimitPolicy" does not exist'),
        ),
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

describe('ApiKeysService org/project binding (RG-2026-05)', () => {
  const userId = 'user-1';
  const orgId = 'org-a';
  const projectId = 'project-a';
  const otherOrgId = 'org-b';
  const otherProjectId = 'project-b';

  const baseKey: ApiKey = {
    id: 'key-1',
    userId,
    projectId,
    policyId: null,
    name: 'prod',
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

  let prisma: {
    project: { findFirst: jest.Mock; findUnique: jest.Mock };
    apiKey: {
      findFirst: jest.Mock;
      findMany: jest.Mock;
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    rateLimitPolicy: { findFirst: jest.Mock };
    apiKeyAuditLog: { create: jest.Mock };
    $queryRawUnsafe: jest.Mock;
  };
  let auditWrite: jest.Mock;
  let service: ApiKeysService;

  function memberProject(overrides?: {
    id?: string;
    organizationId?: string;
    role?: OrgRole;
  }) {
    const id = overrides?.id ?? projectId;
    const organizationId = overrides?.organizationId ?? orgId;
    return {
      id,
      organizationId,
      slug: 'default',
      name: 'Default',
      organization: {
        id: organizationId,
        memberships: [
          {
            id: 'mem-1',
            userId,
            organizationId,
            role: overrides?.role ?? OrgRole.MEMBER,
          },
        ],
      },
    };
  }

  beforeEach(() => {
    resetPolicySchemaCacheForTests();
    auditWrite = jest.fn().mockResolvedValue(undefined);
    prisma = {
      project: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
      },
      apiKey: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      rateLimitPolicy: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      apiKeyAuditLog: {
        create: jest.fn().mockResolvedValue({}),
      },
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
    };
    service = new ApiKeysService(
      prisma as unknown as PrismaService,
      { write: auditWrite } as unknown as AuditService,
    );
  });

  it('allows list for a valid organization/project pair', async () => {
    prisma.project.findFirst.mockResolvedValue(memberProject());
    prisma.apiKey.findMany.mockResolvedValue([baseKey]);

    const keys = await service.listForProject(userId, orgId, projectId);

    expect(keys).toHaveLength(1);
    expect(keys[0].id).toBe('key-1');
    expect(prisma.project.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: projectId, organizationId: orgId },
      }),
    );
  });

  it('returns Project not found when project belongs to a different organization', async () => {
    prisma.project.findFirst.mockResolvedValue(null);

    await expect(
      service.listForProject(userId, orgId, otherProjectId),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prisma.project.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: otherProjectId, organizationId: orgId },
      }),
    );
    expect(prisma.apiKey.findMany).not.toHaveBeenCalled();
  });

  it('returns Project not found for a nonexistent project', async () => {
    prisma.project.findFirst.mockResolvedValue(null);

    await expect(
      service.getInProject(userId, orgId, 'missing-project', 'key-1'),
    ).rejects.toThrow('Project not found');
    expect(prisma.apiKey.findFirst).not.toHaveBeenCalled();
  });

  it('returns API key not found when the key belongs to another project', async () => {
    prisma.project.findFirst.mockResolvedValue(memberProject());
    prisma.apiKey.findFirst.mockResolvedValue(null);

    await expect(
      service.getInProject(userId, orgId, projectId, 'key-other-project'),
    ).rejects.toThrow('API key not found');
  });

  it('rejects read when route orgId does not own the project', async () => {
    prisma.project.findFirst.mockResolvedValue(null);

    await expect(
      service.getInProject(userId, otherOrgId, projectId, 'key-1'),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prisma.project.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: projectId, organizationId: otherOrgId },
      }),
    );
  });

  it('rejects update across organization/project boundaries', async () => {
    prisma.project.findFirst.mockResolvedValue(null);

    await expect(
      service.updateInProject(userId, orgId, otherProjectId, 'key-1', {
        name: 'hijacked',
      }),
    ).rejects.toThrow('Project not found');
    expect(prisma.apiKey.update).not.toHaveBeenCalled();
  });

  it('rejects revoke across organization/project boundaries', async () => {
    prisma.project.findFirst.mockResolvedValue(null);

    await expect(
      service.revokeInProject(userId, orgId, otherProjectId, 'key-1'),
    ).rejects.toThrow('Project not found');
    expect(prisma.apiKey.update).not.toHaveBeenCalled();
  });

  it('rejects rotate across organization/project boundaries', async () => {
    prisma.project.findFirst.mockResolvedValue(null);

    await expect(
      service.rotateInProject(userId, orgId, otherProjectId, 'key-1'),
    ).rejects.toThrow('Project not found');
    expect(prisma.apiKey.update).not.toHaveBeenCalled();
  });

  it('rejects create when route orgId mismatches the project organization', async () => {
    prisma.project.findFirst.mockResolvedValue(null);

    await expect(
      service.createForProject(userId, otherOrgId, projectId, {
        name: 'new-key',
      }),
    ).rejects.toThrow('Project not found');
    expect(prisma.apiKey.create).not.toHaveBeenCalled();
  });

  it('creates an API key for a valid same-tenant request', async () => {
    prisma.project.findFirst.mockResolvedValue(memberProject());
    prisma.apiKey.create.mockResolvedValue(baseKey);

    const created = await service.createForProject(userId, orgId, projectId, {
      name: 'prod',
    });

    expect(created.id).toBe('key-1');
    expect(typeof created.rawKey).toBe('string');
    expect(prisma.apiKey.create).toHaveBeenCalled();
    const createCalls = prisma.apiKey.create.mock.calls as Array<
      [{ data: { projectId: string; name: string; userId: string } }]
    >;
    expect(createCalls[0][0].data.projectId).toBe(projectId);
    expect(createCalls[0][0].data.name).toBe('prod');
    expect(createCalls[0][0].data.userId).toBe(userId);
    expect(auditWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'API_KEY_CREATED',
        organizationId: orgId,
      }),
    );
  });

  it('revokes an API key for a valid same-tenant request', async () => {
    prisma.project.findFirst.mockResolvedValue(memberProject());
    prisma.apiKey.findFirst.mockResolvedValue(baseKey);
    prisma.apiKey.update.mockResolvedValue({
      ...baseKey,
      status: ApiKeyStatus.REVOKED,
      revokedAt: new Date(),
    });

    const revoked = await service.revokeInProject(
      userId,
      orgId,
      projectId,
      'key-1',
    );

    expect(revoked.status).toBe(ApiKeyStatus.REVOKED);
    expect(auditWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'API_KEY_REVOKED',
        organizationId: orgId,
      }),
    );
  });

  it('rotates an API key for a valid same-tenant request', async () => {
    prisma.project.findFirst.mockResolvedValue(memberProject());
    prisma.apiKey.findFirst.mockResolvedValue(baseKey);
    prisma.apiKey.update.mockResolvedValue({
      ...baseKey,
      keyPrefix: 'rg_live_new1',
      keyHash: 'new-hash',
    });

    const rotated = await service.rotateInProject(
      userId,
      orgId,
      projectId,
      'key-1',
    );

    expect(rotated.rawKey).toEqual(expect.any(String));
    expect(auditWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'API_KEY_ROTATED',
        organizationId: orgId,
      }),
    );
  });

  it('rejects mutation when the caller lacks membership in the bound org', async () => {
    prisma.project.findFirst.mockResolvedValue({
      ...memberProject(),
      organization: {
        id: orgId,
        memberships: [],
      },
    });

    await expect(
      service.updateInProject(userId, orgId, projectId, 'key-1', {
        name: 'x',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.apiKey.update).not.toHaveBeenCalled();
  });
});
