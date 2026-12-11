import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InvitationStatus, OrgRole, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import type { EmailDeliveryResult, MailLocale } from '../mail/mail.types';
import {
  buildInviteUrl,
  generateInvitationToken,
  hashInvitationToken,
  invitationTokensEqual,
  normalizeInviteEmail,
} from './invitation.util';
import { canInviteRole } from './membership-permissions';

/**
 * Prisma 7 + driver adapter puts unique-index identity under
 * meta.driverAdapterError.cause.constraint.index (not meta.target).
 * Older shapes may still use meta.target / meta.constraint.
 */
function pendingInviteUniqueConstraintName(
  meta: Record<string, unknown> | undefined,
): string {
  if (!meta) {
    return '';
  }
  const adapterCause = (
    meta.driverAdapterError as
      | { cause?: { constraint?: { index?: unknown; fields?: unknown } } }
      | undefined
  )?.cause;
  const adapterIndex = adapterCause?.constraint?.index;
  if (typeof adapterIndex === 'string' && adapterIndex.length > 0) {
    return adapterIndex;
  }
  if (typeof meta.constraint === 'string') {
    return meta.constraint;
  }
  if (typeof meta.target === 'string') {
    return meta.target;
  }
  return '';
}

/**
 * Map only pending-invitation (org, email) uniqueness conflicts — not tokenHash
 * or unrelated P2002. Matches the exact-email and normalized-email partial
 * unique indexes (…one_pending_per_org_email… / …_norm…).
 */
export function isPendingInviteUniqueConflict(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== 'P2002'
  ) {
    return false;
  }
  const meta = error.meta as Record<string, unknown> | undefined;
  const target = meta?.target;
  if (Array.isArray(target)) {
    const fields = target.map(String);
    if (fields.some((field) => field.includes('tokenHash'))) {
      return false;
    }
    return fields.includes('organizationId') && fields.includes('email');
  }

  const constraint = pendingInviteUniqueConstraintName(meta);
  if (constraint.includes('tokenHash')) {
    return false;
  }
  // Partial / expression unique indexes surface as the index name with the
  // PrismaPg adapter (meta.target is undefined).
  if (constraint.includes('one_pending_per_org_email')) {
    return true;
  }
  if (typeof target === 'string') {
    return (
      target.includes('organizationId') &&
      target.includes('email') &&
      !target.includes('tokenHash')
    );
  }
  return false;
}

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly config: ConfigService,
    private readonly mailService: MailService,
  ) {}

  getEmailStatus() {
    return this.mailService.getPublicStatus();
  }

  async create(
    orgId: string,
    actorUserId: string,
    actorRole: OrgRole,
    emailRaw: string,
    role: OrgRole,
    options: { sendEmail?: boolean; locale?: MailLocale } = {},
  ) {
    if (!canInviteRole(actorRole, role)) {
      throw new ForbiddenException(
        'You cannot invite users with that role',
      );
    }

    const email = normalizeInviteEmail(emailRaw);
    const existingMember = await this.prisma.membership.findFirst({
      where: {
        organizationId: orgId,
        user: { email },
      },
    });
    if (existingMember) {
      throw new ConflictException(
        'User is already a member of this organization',
      );
    }

    const organization = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: { id: true, name: true },
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    const rawToken = generateInvitationToken();
    const tokenHash = hashInvitationToken(rawToken);
    const expiresDays = this.config.get<number>('invitations.expiresDays') ?? 7;
    const expiresAt = new Date(
      Date.now() + Math.max(expiresDays, 1) * 24 * 60 * 60 * 1000,
    );

    // One PENDING row per (org, normalized email) is enforced by partial unique
    // indexes (RG-2026-12 exact email; RG-2026-13 lower(btrim(email))).
    // Revoke expired PENDING rows first so a legitimate re-invite after expiry
    // is not blocked by the uniqueness constraint.
    let invitation;
    try {
      invitation = await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        await tx.organizationInvitation.updateMany({
          where: {
            organizationId: orgId,
            email,
            status: InvitationStatus.PENDING,
            expiresAt: { lte: now },
          },
          data: {
            status: InvitationStatus.REVOKED,
            revokedAt: now,
          },
        });

        const activePending = await tx.organizationInvitation.findFirst({
          where: {
            organizationId: orgId,
            email,
            status: InvitationStatus.PENDING,
            expiresAt: { gt: now },
          },
          select: { id: true },
        });
        if (activePending) {
          throw new ConflictException(
            'An active invitation already exists for this email',
          );
        }

        return tx.organizationInvitation.create({
          data: {
            organizationId: orgId,
            email,
            role,
            tokenHash,
            status: InvitationStatus.PENDING,
            invitedByUserId: actorUserId,
            expiresAt,
          },
          include: {
            invitedBy: { select: { id: true, email: true, name: true } },
          },
        });
      });
    } catch (error: unknown) {
      if (error instanceof ConflictException) {
        throw error;
      }
      if (isPendingInviteUniqueConflict(error)) {
        throw new ConflictException(
          'An active invitation already exists for this email',
        );
      }
      throw error;
    }

    await this.auditService.write({
      action: 'INVITATION_CREATED',
      organizationId: orgId,
      actorUserId,
      entityType: 'OrganizationInvitation',
      entityId: invitation.id,
      metadata: { email, role },
    });

    const inviteUrl = this.buildTrustedInviteUrl(rawToken);
    const emailDelivery = await this.maybeSendInvitationEmail({
      sendEmail: options.sendEmail === true,
      locale: options.locale,
      invitationId: invitation.id,
      organizationId: orgId,
      actorUserId,
      organizationName: organization.name,
      email,
      role,
      expiresAt,
      inviteUrl,
      inviterName: invitation.invitedBy.name,
      inviterEmail: invitation.invitedBy.email,
      auditActionPrefix: 'create',
    });

    return {
      ...this.toDto(invitation),
      token: rawToken,
      inviteUrl,
      emailDelivery,
    };
  }

  async resend(
    orgId: string,
    invitationId: string,
    actorUserId: string,
    actorRole: OrgRole,
    options: { locale?: MailLocale } = {},
  ) {
    const existing = await this.prisma.organizationInvitation.findFirst({
      where: { id: invitationId, organizationId: orgId },
      include: {
        invitedBy: { select: { id: true, email: true, name: true } },
        organization: { select: { id: true, name: true } },
      },
    });
    if (!existing) {
      throw new NotFoundException('Invitation not found');
    }
    if (existing.status !== InvitationStatus.PENDING) {
      throw new BadRequestException(
        existing.status === InvitationStatus.ACCEPTED
          ? 'Accepted invitations cannot be resent'
          : 'Revoked invitations cannot be resent',
      );
    }
    if (existing.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException('Expired invitations cannot be resent');
    }
    if (actorRole === OrgRole.ADMIN && existing.role !== OrgRole.MEMBER) {
      throw new ForbiddenException(
        'ADMIN can only resend MEMBER invitations',
      );
    }
    if (actorRole !== OrgRole.OWNER && actorRole !== OrgRole.ADMIN) {
      throw new ForbiddenException('Insufficient permissions');
    }

    const rawToken = generateInvitationToken();
    const tokenHash = hashInvitationToken(rawToken);
    const expiresDays =
      this.config.get<number>('invitations.expiresDays') ?? 7;
    const expiresAt = new Date(
      Date.now() + Math.max(expiresDays, 1) * 24 * 60 * 60 * 1000,
    );

    const rotated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.organizationInvitation.updateMany({
        where: {
          id: invitationId,
          organizationId: orgId,
          status: InvitationStatus.PENDING,
          expiresAt: { gt: new Date() },
        },
        data: {
          tokenHash,
          expiresAt,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException(
          'Invitation is no longer available to resend',
        );
      }
      return tx.organizationInvitation.findUniqueOrThrow({
        where: { id: invitationId },
        include: {
          invitedBy: { select: { id: true, email: true, name: true } },
          organization: { select: { id: true, name: true } },
        },
      });
    });

    await this.auditService.write({
      action: 'INVITATION_RESENT',
      organizationId: orgId,
      actorUserId,
      entityType: 'OrganizationInvitation',
      entityId: invitationId,
      metadata: { email: rotated.email, role: rotated.role },
    });

    const inviteUrl = this.buildTrustedInviteUrl(rawToken);
    const emailDelivery = await this.maybeSendInvitationEmail({
      sendEmail: true,
      locale: options.locale,
      invitationId,
      organizationId: orgId,
      actorUserId,
      organizationName: rotated.organization.name,
      email: rotated.email,
      role: rotated.role,
      expiresAt: rotated.expiresAt,
      inviteUrl,
      inviterName: rotated.invitedBy.name,
      inviterEmail: rotated.invitedBy.email,
      auditActionPrefix: 'resend',
    });

    return {
      ...this.toDto(rotated),
      token: rawToken,
      inviteUrl,
      emailDelivery,
    };
  }

  async listPending(orgId: string) {
    const now = new Date();
    const rows = await this.prisma.organizationInvitation.findMany({
      where: {
        organizationId: orgId,
        status: InvitationStatus.PENDING,
      },
      include: {
        invitedBy: { select: { id: true, email: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.toDto(row, now));
  }

  async revoke(
    orgId: string,
    invitationId: string,
    actorUserId: string,
    actorRole: OrgRole,
  ) {
    const invitation = await this.prisma.organizationInvitation.findFirst({
      where: { id: invitationId, organizationId: orgId },
    });
    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }
    if (invitation.status !== InvitationStatus.PENDING) {
      throw new BadRequestException('Only pending invitations can be revoked');
    }
    if (actorRole === OrgRole.ADMIN && invitation.role !== OrgRole.MEMBER) {
      throw new ForbiddenException(
        'ADMIN can only revoke MEMBER invitations',
      );
    }

    const updated = await this.prisma.organizationInvitation.update({
      where: { id: invitation.id },
      data: {
        status: InvitationStatus.REVOKED,
        revokedAt: new Date(),
      },
      include: {
        invitedBy: { select: { id: true, email: true, name: true } },
      },
    });

    await this.auditService.write({
      action: 'INVITATION_REVOKED',
      organizationId: orgId,
      actorUserId,
      entityType: 'OrganizationInvitation',
      entityId: invitation.id,
      metadata: { email: invitation.email, role: invitation.role },
    });

    return this.toDto(updated);
  }

  async preview(rawToken: string) {
    if (!rawToken || rawToken.trim().length < 32) {
      throw new NotFoundException('Invitation not found');
    }
    const invitation = await this.findByRawToken(rawToken.trim());
    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }
    const expired = invitation.expiresAt.getTime() <= Date.now();
    if (
      invitation.status !== InvitationStatus.PENDING ||
      expired
    ) {
      throw new BadRequestException(
        invitation.status === InvitationStatus.REVOKED
          ? 'Invitation has been revoked'
          : invitation.status === InvitationStatus.ACCEPTED
            ? 'Invitation has already been accepted'
            : 'Invitation has expired',
      );
    }

    return {
      organizationId: invitation.organizationId,
      organizationName: invitation.organization.name,
      email: invitation.email,
      role: invitation.role,
      expiresAt: invitation.expiresAt.toISOString(),
      expired: false,
    };
  }

  async accept(rawToken: string, userId: string, userEmail: string) {
    const tokenHash = hashInvitationToken(rawToken);
    const email = normalizeInviteEmail(userEmail);

    const result = await this.prisma.$transaction(async (tx) => {
      const invitation = await tx.organizationInvitation.findUnique({
        where: { tokenHash },
        include: { organization: { select: { id: true, name: true } } },
      });

      if (!invitation || !invitationTokensEqual(invitation.tokenHash, tokenHash)) {
        throw new NotFoundException('Invitation not found');
      }
      if (invitation.status === InvitationStatus.REVOKED) {
        throw new BadRequestException('Invitation has been revoked');
      }
      if (invitation.status === InvitationStatus.ACCEPTED) {
        throw new BadRequestException('Invitation has already been accepted');
      }
      if (invitation.expiresAt.getTime() <= Date.now()) {
        throw new BadRequestException('Invitation has expired');
      }
      if (normalizeInviteEmail(invitation.email) !== email) {
        throw new ForbiddenException(
          'Signed-in email does not match this invitation',
        );
      }

      const existing = await tx.membership.findUnique({
        where: {
          userId_organizationId: {
            userId,
            organizationId: invitation.organizationId,
          },
        },
      });
      if (existing) {
        throw new ConflictException(
          'You are already a member of this organization',
        );
      }

      const claimed = await tx.organizationInvitation.updateMany({
        where: {
          id: invitation.id,
          status: InvitationStatus.PENDING,
          expiresAt: { gt: new Date() },
          tokenHash,
        },
        data: {
          status: InvitationStatus.ACCEPTED,
          acceptedAt: new Date(),
          acceptedByUserId: userId,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException(
          'Invitation is no longer available to accept',
        );
      }

      const membership = await tx.membership.create({
        data: {
          userId,
          organizationId: invitation.organizationId,
          role: invitation.role,
        },
        include: {
          user: { select: { email: true, name: true } },
        },
      });

      return { invitation, membership };
    });

    await this.auditService.write({
      action: 'INVITATION_ACCEPTED',
      organizationId: result.invitation.organizationId,
      actorUserId: userId,
      entityType: 'OrganizationInvitation',
      entityId: result.invitation.id,
      metadata: {
        email: result.invitation.email,
        role: result.invitation.role,
      },
    });

    await this.auditService.write({
      action: 'MEMBER_ADDED',
      organizationId: result.invitation.organizationId,
      actorUserId: userId,
      entityType: 'Membership',
      entityId: result.membership.id,
      metadata: {
        email: result.membership.user.email,
        role: result.membership.role,
        via: 'invitation',
      },
    });

    return {
      organizationId: result.invitation.organizationId,
      organizationName: result.invitation.organization.name,
      membership: {
        id: result.membership.id,
        userId: result.membership.userId,
        organizationId: result.membership.organizationId,
        role: result.membership.role,
        email: result.membership.user.email,
        name: result.membership.user.name,
        createdAt: result.membership.createdAt,
      },
    };
  }

  private async maybeSendInvitationEmail(input: {
    sendEmail: boolean;
    locale?: MailLocale;
    invitationId: string;
    organizationId: string;
    actorUserId: string;
    organizationName: string;
    email: string;
    role: OrgRole;
    expiresAt: Date;
    inviteUrl: string;
    inviterName: string | null;
    inviterEmail: string;
    auditActionPrefix: 'create' | 'resend';
  }): Promise<EmailDeliveryResult> {
    if (!input.sendEmail) {
      return { status: 'skipped', code: 'email_not_requested' };
    }

    if (!this.mailService.isConfigured()) {
      await this.auditService.write({
        action: 'INVITATION_EMAIL_FAILED',
        organizationId: input.organizationId,
        actorUserId: input.actorUserId,
        entityType: 'OrganizationInvitation',
        entityId: input.invitationId,
        metadata: {
          email: input.email,
          reason: 'not_configured',
          via: input.auditActionPrefix,
        },
      });
      return { status: 'not_configured', code: 'smtp_not_configured' };
    }

    const delivery = await this.mailService.sendInvitationEmail({
      to: input.email,
      locale: input.locale === 'fa' ? 'fa' : 'en',
      organizationName: input.organizationName,
      role: input.role,
      inviterName: input.inviterName,
      inviterEmail: input.inviterEmail,
      expiresAt: input.expiresAt,
      inviteUrl: input.inviteUrl,
    });

    await this.auditService.write({
      action:
        delivery.status === 'sent'
          ? 'INVITATION_EMAIL_SENT'
          : 'INVITATION_EMAIL_FAILED',
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      entityType: 'OrganizationInvitation',
      entityId: input.invitationId,
      metadata: {
        email: input.email,
        reason: delivery.code ?? delivery.status,
        via: input.auditActionPrefix,
      },
    });

    return delivery;
  }

  private buildTrustedInviteUrl(rawToken: string): string {
    const webOrigin =
      this.config.get<string>('invitations.webOrigin') ??
      'http://localhost:3001';
    return buildInviteUrl(webOrigin, rawToken);
  }

  private async findByRawToken(rawToken: string) {
    const tokenHash = hashInvitationToken(rawToken);
    const invitation = await this.prisma.organizationInvitation.findUnique({
      where: { tokenHash },
      include: {
        organization: { select: { id: true, name: true } },
      },
    });
    if (!invitation) return null;
    if (!invitationTokensEqual(invitation.tokenHash, tokenHash)) {
      return null;
    }
    return invitation;
  }

  private toDto(
    row: {
      id: string;
      organizationId: string;
      email: string;
      role: OrgRole;
      status: InvitationStatus;
      expiresAt: Date;
      createdAt: Date;
      invitedBy: { id: string; email: string; name: string | null };
    },
    now = new Date(),
  ) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      email: row.email,
      role: row.role,
      status: row.status,
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      invitedBy: row.invitedBy,
      expired:
        row.status === InvitationStatus.PENDING &&
        row.expiresAt.getTime() <= now.getTime(),
    };
  }
}
