import {
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { OrgRole } from '@prisma/client';

/** Roles that may be assigned via invite or role-change APIs. */
export const ASSIGNABLE_ROLES: OrgRole[] = [OrgRole.ADMIN, OrgRole.MEMBER];

export function assertAssignableRole(role: OrgRole): void {
  if (role === OrgRole.OWNER) {
    throw new BadRequestException(
      'Ownership transfer via role assignment is not supported',
    );
  }
  if (role === OrgRole.BILLING) {
    throw new BadRequestException(
      'BILLING is a legacy role and cannot be assigned',
    );
  }
  if (!ASSIGNABLE_ROLES.includes(role)) {
    throw new BadRequestException('Invalid role');
  }
}

export function canInviteRole(actorRole: OrgRole, targetRole: OrgRole): boolean {
  assertAssignableRole(targetRole);
  if (actorRole === OrgRole.OWNER) {
    return targetRole === OrgRole.ADMIN || targetRole === OrgRole.MEMBER;
  }
  if (actorRole === OrgRole.ADMIN) {
    return targetRole === OrgRole.MEMBER;
  }
  return false;
}

export function canChangeMemberRole(params: {
  actorRole: OrgRole;
  targetRole: OrgRole;
  nextRole: OrgRole;
  actorUserId: string;
  targetUserId: string;
}): void {
  const { actorRole, targetRole, nextRole, actorUserId, targetUserId } = params;
  assertAssignableRole(nextRole);

  if (targetRole === OrgRole.OWNER) {
    throw new ForbiddenException('Cannot modify an OWNER membership');
  }
  if (targetRole === OrgRole.BILLING && actorRole !== OrgRole.OWNER) {
    throw new ForbiddenException('Insufficient permissions for this membership');
  }

  if (actorRole === OrgRole.OWNER) {
    if (nextRole === OrgRole.ADMIN || nextRole === OrgRole.MEMBER) {
      return;
    }
  }

  if (actorRole === OrgRole.ADMIN) {
    if (targetRole !== OrgRole.MEMBER) {
      throw new ForbiddenException('ADMIN can only manage MEMBER roles');
    }
    if (nextRole !== OrgRole.MEMBER) {
      throw new ForbiddenException('ADMIN cannot promote members');
    }
    if (actorUserId === targetUserId) {
      throw new ForbiddenException('Cannot change your own role');
    }
    return;
  }

  throw new ForbiddenException('Insufficient permissions to change roles');
}

export function canRemoveMember(params: {
  actorRole: OrgRole;
  targetRole: OrgRole;
  actorUserId: string;
  targetUserId: string;
}): void {
  const { actorRole, targetRole, actorUserId, targetUserId } = params;

  if (targetRole === OrgRole.OWNER) {
    throw new ForbiddenException('Cannot remove an OWNER');
  }

  if (actorRole === OrgRole.OWNER) {
    return;
  }

  if (actorRole === OrgRole.ADMIN) {
    if (targetRole !== OrgRole.MEMBER) {
      throw new ForbiddenException('ADMIN can only remove MEMBER users');
    }
    if (actorUserId === targetUserId) {
      throw new ForbiddenException('Cannot remove yourself with ADMIN role');
    }
    return;
  }

  throw new ForbiddenException('Insufficient permissions to remove members');
}
