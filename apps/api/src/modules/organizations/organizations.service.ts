import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrgRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { slugify, uniqueSlug } from '../../common/utils/slug.util';
import { ensureDefaultPolicyForProject } from '../policies/ensure-default-policy';
import { CreateOrganizationDto } from './dto/create-organization.dto';
import { UpdateOrganizationDto } from './dto/update-organization.dto';
import { AddMemberDto } from './dto/add-member.dto';
import {
  assertAssignableRole,
  canChangeMemberRole,
  canRemoveMember,
} from './membership-permissions';

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async create(userId: string, dto: CreateOrganizationDto) {
    const baseSlug = dto.slug ? slugify(dto.slug) : slugify(dto.name);
    let slug = baseSlug || uniqueSlug('org');
    const existing = await this.prisma.organization.findUnique({
      where: { slug },
    });
    if (existing) {
      slug = uniqueSlug(baseSlug || 'org');
    }

    const organization = await this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: dto.name.trim(),
          slug,
        },
      });

      await tx.membership.create({
        data: {
          userId,
          organizationId: org.id,
          role: OrgRole.OWNER,
        },
      });

      const project = await tx.project.create({
        data: {
          organizationId: org.id,
          name: 'Default',
          slug: 'default',
        },
      });

      return { org, projectId: project.id };
    });

    await ensureDefaultPolicyForProject(
      this.prisma,
      organization.projectId,
    );

    await this.auditService.write({
      action: 'ORG_CREATED',
      organizationId: organization.org.id,
      actorUserId: userId,
      entityType: 'Organization',
      entityId: organization.org.id,
      metadata: {
        name: organization.org.name,
        slug: organization.org.slug,
      },
    });

    return { ...organization.org, role: OrgRole.OWNER };
  }

  async listForUser(userId: string) {
    const memberships = await this.prisma.membership.findMany({
      where: { userId },
      include: { organization: true },
      orderBy: { createdAt: 'asc' },
    });

    return memberships.map((m) => ({
      ...m.organization,
      role: m.role,
    }));
  }

  async getForMember(userId: string, orgId: string) {
    const membership = await this.prisma.membership.findUnique({
      where: {
        userId_organizationId: { userId, organizationId: orgId },
      },
      include: { organization: true },
    });
    if (!membership) {
      throw new NotFoundException('Organization not found');
    }
    return {
      ...membership.organization,
      role: membership.role,
    };
  }

  async update(orgId: string, userId: string, dto: UpdateOrganizationDto) {
    const updated = await this.prisma.organization.update({
      where: { id: orgId },
      data: {
        name: dto.name?.trim(),
      },
    });

    await this.auditService.write({
      action: 'ORG_UPDATED',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'Organization',
      entityId: orgId,
      metadata: { name: updated.name },
    });

    return updated;
  }

  async listMembers(orgId: string) {
    const members = await this.prisma.membership.findMany({
      where: { organizationId: orgId },
      include: {
        user: {
          select: { id: true, email: true, name: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return members.map((m) => ({
      id: m.id,
      userId: m.userId,
      organizationId: m.organizationId,
      role: m.role,
      email: m.user.email,
      name: m.user.name,
      createdAt: m.createdAt,
    }));
  }

  async addMember(
    orgId: string,
    actorUserId: string,
    actorRole: OrgRole,
    dto: AddMemberDto,
  ) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      throw new NotFoundException('User with that email was not found');
    }

    const role = dto.role ?? OrgRole.MEMBER;
    assertAssignableRole(role);
    if (actorRole === OrgRole.ADMIN && role !== OrgRole.MEMBER) {
      throw new ForbiddenException('ADMIN can only add MEMBER users');
    }

    try {
      const membership = await this.prisma.membership.create({
        data: {
          userId: user.id,
          organizationId: orgId,
          role,
        },
        include: {
          user: { select: { email: true, name: true } },
        },
      });

      await this.auditService.write({
        action: 'MEMBER_ADDED',
        organizationId: orgId,
        actorUserId,
        entityType: 'Membership',
        entityId: membership.id,
        metadata: { email: user.email, role, via: 'direct' },
      });

      return {
        id: membership.id,
        userId: membership.userId,
        organizationId: membership.organizationId,
        role: membership.role,
        email: membership.user.email,
        name: membership.user.name,
        createdAt: membership.createdAt,
      };
    } catch {
      throw new ConflictException('User is already a member');
    }
  }

  async updateMemberRole(
    orgId: string,
    membershipId: string,
    actorUserId: string,
    actorRole: OrgRole,
    nextRole: OrgRole,
  ) {
    const membership = await this.prisma.membership.findFirst({
      where: { id: membershipId, organizationId: orgId },
      include: { user: { select: { email: true, name: true } } },
    });
    if (!membership) {
      throw new NotFoundException('Membership not found');
    }

    canChangeMemberRole({
      actorRole,
      targetRole: membership.role,
      nextRole,
      actorUserId,
      targetUserId: membership.userId,
    });

    if (membership.role === nextRole) {
      return {
        id: membership.id,
        userId: membership.userId,
        organizationId: membership.organizationId,
        role: membership.role,
        email: membership.user.email,
        name: membership.user.name,
        createdAt: membership.createdAt,
      };
    }

    const updated = await this.prisma.membership.update({
      where: { id: membership.id },
      data: { role: nextRole },
      include: { user: { select: { email: true, name: true } } },
    });

    await this.auditService.write({
      action: 'MEMBER_ROLE_CHANGED',
      organizationId: orgId,
      actorUserId,
      entityType: 'Membership',
      entityId: membership.id,
      metadata: {
        email: membership.user.email,
        fromRole: membership.role,
        toRole: nextRole,
      },
    });

    return {
      id: updated.id,
      userId: updated.userId,
      organizationId: updated.organizationId,
      role: updated.role,
      email: updated.user.email,
      name: updated.user.name,
      createdAt: updated.createdAt,
    };
  }

  async removeMember(
    orgId: string,
    membershipId: string,
    actorUserId: string,
    actorRole: OrgRole,
  ) {
    const membership = await this.prisma.membership.findFirst({
      where: { id: membershipId, organizationId: orgId },
      include: { user: { select: { email: true, name: true } } },
    });
    if (!membership) {
      throw new NotFoundException('Membership not found');
    }

    canRemoveMember({
      actorRole,
      targetRole: membership.role,
      actorUserId,
      targetUserId: membership.userId,
    });

    // canRemoveMember already rejects OWNER targets; keep an explicit guard.
    if (membership.role === OrgRole.OWNER) {
      throw new ForbiddenException('Cannot remove an OWNER');
    }

    await this.prisma.membership.delete({ where: { id: membership.id } });

    await this.auditService.write({
      action: 'MEMBER_REMOVED',
      organizationId: orgId,
      actorUserId,
      entityType: 'Membership',
      entityId: membership.id,
      metadata: {
        email: membership.user.email,
        role: membership.role,
      },
    });

    return { success: true };
  }

  async getActorMembership(orgId: string, userId: string) {
    const membership = await this.prisma.membership.findUnique({
      where: {
        userId_organizationId: { userId, organizationId: orgId },
      },
    });
    if (!membership) {
      throw new ForbiddenException('You are not a member of this organization');
    }
    return membership;
  }
}
