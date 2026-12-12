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