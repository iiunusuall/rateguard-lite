import {
  ConflictException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InvitationStatus, OrgRole } from '@prisma/client';
import { InvitationsService } from './invitations.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { hashInvitationToken } from './invitation.util';

describe('InvitationsService', () => {
  const audit = { write: jest.fn() };
  const config = {
    get: jest.fn((key: string) => {
      if (key === 'invitations.expiresDays') return 7;
      if (key === 'invitations.webOrigin') return 'http://localhost:3001';
      return undefined;
    }),
  };
  const mail = {
    isConfigured: jest.fn().mockReturnValue(false),
    getPublicStatus: jest.fn().mockReturnValue({
      configured: false,
      status: 'not_configured',
    }),
    sendInvitationEmail: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mail.isConfigured.mockReturnValue(false);
  });

  function buildService(prisma: unknown) {
    return new InvitationsService(
      prisma as PrismaService,
      audit as unknown as AuditService,
      config as unknown as ConfigService,
      mail as unknown as MailService,
    );
  }

  it('rejects duplicate active invitations', async () => {
    const prisma = {
      membership: { findFirst: jest.fn().mockResolvedValue(null) },
      organizationInvitation: {
        findFirst: jest.fn().mockResolvedValue({ id: 'existing' }),
        create: jest.fn(),
      },
    };
    await expect(
      buildService(prisma).create(
        'org',
        'actor',
        OrgRole.OWNER,
        'a@b.com',
        OrgRole.MEMBER,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects ADMIN inviting ADMIN', async () => {
    await expect(
      buildService({}).create(
        'org',
        'actor',
        OrgRole.ADMIN,
        'a@b.com',
        OrgRole.ADMIN,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('creates invitation without SMTP and returns not_configured when email requested', async () => {
    const prisma = {
      membership: { findFirst: jest.fn().mockResolvedValue(null) },
      organization: {
        findUnique: jest.fn().mockResolvedValue({ id: 'org', name: 'Acme' }),
      },
      organizationInvitation: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'inv1',
          organizationId: 'org',
          email: 'a@b.com',
          role: OrgRole.MEMBER,
          status: InvitationStatus.PENDING,
          expiresAt: new Date(Date.now() + 60_000),
          createdAt: new Date(),
          invitedBy: { id: 'actor', email: 'owner@x.com', name: 'Owner' },
        }),
      },
    };
    const result = await buildService(prisma).create(
      'org',
      'actor',
      OrgRole.OWNER,
      'a@b.com',
      OrgRole.MEMBER,
      { sendEmail: true, locale: 'en' },
    );
    expect(result.inviteUrl).toContain('/invitations/accept?token=');
    expect(result.emailDelivery.status).toBe('not_configured');
    expect(mail.sendInvitationEmail).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('tokenHash');
  });

  it('keeps invitation when SMTP delivery fails', async () => {
    mail.isConfigured.mockReturnValue(true);
    mail.sendInvitationEmail.mockResolvedValue({
      status: 'failed',
      code: 'smtp_delivery_failed',
    });
    const prisma = {
      membership: { findFirst: jest.fn().mockResolvedValue(null) },
      organization: {
        findUnique: jest.fn().mockResolvedValue({ id: 'org', name: 'Acme' }),
      },
      organizationInvitation: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'inv1',
          organizationId: 'org',
          email: 'a@b.com',
          role: OrgRole.MEMBER,
          status: InvitationStatus.PENDING,
          expiresAt: new Date(Date.now() + 60_000),
          createdAt: new Date(),
          invitedBy: { id: 'actor', email: 'owner@x.com', name: 'Owner' },
        }),
      },
    };
    const result = await buildService(prisma).create(
      'org',
      'actor',
      OrgRole.OWNER,
      'a@b.com',
      OrgRole.MEMBER,
      { sendEmail: true },
    );
    expect(result.emailDelivery.status).toBe('failed');
    expect(result.inviteUrl).toBeTruthy();
    expect(prisma.organizationInvitation.create).toHaveBeenCalled();
  });

  it('rejects resend for expired invitations', async () => {
    const prisma = {
      organizationInvitation: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'inv1',
          organizationId: 'org',
          email: 'a@b.com',
          role: OrgRole.MEMBER,
          status: InvitationStatus.PENDING,
          expiresAt: new Date(Date.now() - 1000),
        }),
      },
    };
    await expect(
      buildService(prisma).resend('org', 'inv1', 'actor', OrgRole.OWNER),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts a valid invitation once via transactional claim', async () => {
    const token = 'a'.repeat(64);
    const tokenHash = hashInvitationToken(token);
    const prisma = {
      $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          organizationInvitation: {
            findUnique: jest.fn().mockResolvedValue({
              id: 'inv1',
              organizationId: 'org1',
              email: 'user@example.com',
              role: OrgRole.MEMBER,
              tokenHash,
              status: InvitationStatus.PENDING,
              expiresAt: new Date(Date.now() + 60_000),
              organization: { id: 'org1', name: 'Acme' },
            }),
            updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          },
          membership: {
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockResolvedValue({
              id: 'mem1',
              userId: 'user1',
              organizationId: 'org1',
              role: OrgRole.MEMBER,
              createdAt: new Date(),
              user: { email: 'user@example.com', name: 'User' },
            }),
          },
        };
        return fn(tx);
      }),
    };
    const result = await buildService(prisma).accept(
      token,
      'user1',
      'user@example.com',
    );
    expect(result.organizationId).toBe('org1');
    expect(audit.write).toHaveBeenCalled();
  });
});
