import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from './audit.service';
import { OrgRole } from '@prisma/client';
import { ORG_AUDIT_ACTIONS, ORG_AUDIT_ENTITY_TYPES } from '@rateguard/shared';
import { ORG_ROLES_KEY } from '../../common/decorators/require-roles.decorator';
import { AuditController } from './audit.controller';

describe('organization audit catalog', () => {
  it('includes recorded admin actions and entity types', () => {
    for (const action of [
      'POLICY_UPDATED',
      'UPSTREAM_DELETED',
      'WEBHOOK_SECRET_ROTATED',
      'PROJECT_CREATED',
      'API_KEY_UPDATED',
      'API_KEY_ROTATED',
      'RATE_LIMIT_RULE_CREATED',
      'MEMBER_ROLE_CHANGED',
      'INVITATION_ACCEPTED',
    ]) {
      expect(ORG_AUDIT_ACTIONS).toContain(action);
    }
    for (const entity of [
      'RateLimitPolicy',
      'Upstream',
      'ProjectWebhook',
      'Project',
      'ApiKey',
      'RateLimitRule',
      'Membership',
      'OrganizationInvitation',
    ]) {
      expect(ORG_AUDIT_ENTITY_TYPES).toContain(entity);
    }
  });

  it('keeps audit list access limited to owners and admins', () => {
    const roles = Reflect.getMetadata(
      ORG_ROLES_KEY,
      AuditController.prototype.list,
    ) as OrgRole[] | undefined;
    expect(roles).toEqual([OrgRole.OWNER, OrgRole.ADMIN]);
    expect(roles).not.toContain(OrgRole.MEMBER);
    expect(roles).not.toContain(OrgRole.BILLING);
  });

  it('keeps login and password events off the organization feed', () => {
    expect(ORG_AUDIT_ACTIONS).not.toContain('USER_LOGIN');
    expect(ORG_AUDIT_ACTIONS).not.toContain('USER_REGISTERED');
    expect(ORG_AUDIT_ACTIONS).not.toContain('PASSWORD_RESET_COMPLETED');
    expect(ORG_AUDIT_ENTITY_TYPES).not.toContain('User');
  });
});

describe('audit date filters', () => {
  const count = jest.fn().mockResolvedValue(0);
  const findMany = jest.fn().mockResolvedValue([]);
  const service = new AuditService({ auditLog: { count, findMany } } as unknown as PrismaService);
  const controller = new AuditController(service);
  const start = '2026-03-08T05:00:00.000Z';
  const end = '2026-03-09T04:00:00.000Z';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses the same half-open range for row count and pagination', async () => {
    await controller.list('org-fixture', '2', '20', 'ORG_CREATED', 'Organization', start, end);
    const where = {
      organizationId: 'org-fixture',
      action: 'ORG_CREATED',
      entityType: 'Organization',
      createdAt: { gte: new Date(start), lt: new Date(end) },
    };
    expect(count).toHaveBeenCalledWith({ where });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where,
      skip: 20,
      take: 20,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    }));
  });

  it('supports an upper bound by itself and leaves unfiltered clients unchanged', async () => {
    await controller.list('org-fixture', undefined, undefined, undefined, undefined, undefined, end);
    expect(count).toHaveBeenLastCalledWith({
      where: { organizationId: 'org-fixture', createdAt: { lt: new Date(end) } },
    });
    await controller.list('org-fixture');
    expect(count).toHaveBeenLastCalledWith({ where: { organizationId: 'org-fixture' } });
  });

  it.each([
    ['2026-02-30T00:00:00.000Z', undefined],
    ['', undefined],
    [undefined, [end, end]],
    [end, start],
    [start, start],
  ])('rejects invalid date bounds before querying audit rows', (from, to) => {
    expect(() => controller.list('org-fixture', undefined, undefined, undefined, undefined, from, to))
      .toThrow(BadRequestException);
    expect(count).not.toHaveBeenCalled();
  });
});
