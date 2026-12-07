import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { OrgRole } from '@prisma/client';
import {
  assertAssignableRole,
  canChangeMemberRole,
  canInviteRole,
  canRemoveMember,
} from './membership-permissions';

describe('membership-permissions', () => {
  it('blocks OWNER and BILLING assignment', () => {
    expect(() => assertAssignableRole(OrgRole.OWNER)).toThrow(
      BadRequestException,
    );
    expect(() => assertAssignableRole(OrgRole.BILLING)).toThrow(
      BadRequestException,
    );
  });

  it('enforces invite role matrix', () => {
    expect(canInviteRole(OrgRole.OWNER, OrgRole.ADMIN)).toBe(true);
    expect(canInviteRole(OrgRole.OWNER, OrgRole.MEMBER)).toBe(true);
    expect(canInviteRole(OrgRole.ADMIN, OrgRole.MEMBER)).toBe(true);
    expect(canInviteRole(OrgRole.ADMIN, OrgRole.ADMIN)).toBe(false);
    expect(canInviteRole(OrgRole.MEMBER, OrgRole.MEMBER)).toBe(false);
  });

  it('prevents modifying OWNER and unauthorized promotions', () => {
    expect(() =>
      canChangeMemberRole({
        actorRole: OrgRole.OWNER,
        targetRole: OrgRole.OWNER,
        nextRole: OrgRole.MEMBER,
        actorUserId: 'a',
        targetUserId: 'b',
      }),
    ).toThrow(ForbiddenException);

    expect(() =>
      canChangeMemberRole({
        actorRole: OrgRole.ADMIN,
        targetRole: OrgRole.MEMBER,
        nextRole: OrgRole.ADMIN,
        actorUserId: 'a',
        targetUserId: 'b',
      }),
    ).toThrow(ForbiddenException);
  });

  it('prevents removing OWNER and ADMIN removing ADMIN', () => {
    expect(() =>
      canRemoveMember({
        actorRole: OrgRole.OWNER,
        targetRole: OrgRole.OWNER,
        actorUserId: 'a',
        targetUserId: 'b',
      }),
    ).toThrow(ForbiddenException);

    expect(() =>
      canRemoveMember({
        actorRole: OrgRole.ADMIN,
        targetRole: OrgRole.ADMIN,
        actorUserId: 'a',
        targetUserId: 'b',
      }),
    ).toThrow(ForbiddenException);
  });
});
