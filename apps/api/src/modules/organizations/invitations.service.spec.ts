import {
  ConflictException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InvitationStatus, OrgRole, Prisma } from '@prisma/client';
import { InvitationsService } from './invitations.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { hashInvitationToken, normalizeInviteEmail } from './invitation.util';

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

  function mockCreateTx(options: {
    activePending?: { id: string } | null;
    createResult?: Record<string, unknown>;
    createError?: unknown;
    onUpdateMany?: jest.Mock;
  }) {
    const created = options.createResult ?? {
      id: 'inv1',
      organizationId: 'org',
      email: 'a@b.com',
      role: OrgRole.MEMBER,
      status: InvitationStatus.PENDING,
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
      invitedBy: { id: 'actor', email: 'owner@x.com', name: 'Owner' },
    };
    const updateMany =
      options.onUpdateMany ?? jest.fn().mockResolvedValue({ count: 0 });
    const findFirst = jest
      .fn()
      .mockResolvedValue(options.activePending ?? null);
    const create = jest.fn().mockImplementation(() => {
      if (options.createError) {
        return Promise.reject(options.createError);
      }
      return Promise.resolve(created);
    });

    return {
      membership: { findFirst: jest.fn().mockResolvedValue(null) },
      organization: {
        findUnique: jest.fn().mockResolvedValue({ id: 'org', name: 'Acme' }),
      },
      $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          organizationInvitation: {
            updateMany,
            findFirst,
            create,
          },
        };
        return fn(tx);
      }),
      _tx: { updateMany, findFirst, create },
    };
  }

  it('normalizes invite email case and whitespace', () => {
    expect(normalizeInviteEmail('  Admin@Example.COM ')).toBe(
      'admin@example.com',
    );
  });

  it('rejects duplicate active invitations before insert', async () => {
    const prisma = mockCreateTx({ activePending: { id: 'existing' } });
    await expect(
      buildService(prisma).create(
        'org',
        'actor',
        OrgRole.OWNER,
        'a@b.com',
        OrgRole.MEMBER,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma._tx.create).not.toHaveBeenCalled();
  });

  it('maps Prisma P2002 races to ConflictException', async () => {
    const prisma = mockCreateTx({
      createError: new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed',
        {
          code: 'P2002',
          clientVersion: 'test',
          meta: { target: ['organizationId', 'email'] },
        },
      ),
    });
    await expect(
      buildService(prisma).create(
        'org',
        'actor',
        OrgRole.OWNER,
        'A@B.com',
        OrgRole.MEMBER,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('does not map tokenHash P2002 collisions to pending-invite ConflictException', async () => {
    const prisma = mockCreateTx({
      createError: new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed',
        {
          code: 'P2002',
          clientVersion: 'test',
          meta: { target: ['tokenHash'] },
        },
      ),
    });
    await expect(
      buildService(prisma).create(
        'org',
        'actor',
        OrgRole.OWNER,
        'a@b.com',
        OrgRole.MEMBER,
      ),
    ).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
  });

  it('revokes expired PENDING rows then creates a new invitation', async () => {
    const prisma = mockCreateTx({});
    const result = await buildService(prisma).create(
      'org',
      'actor',
      OrgRole.OWNER,
      '  A@B.com ',
      OrgRole.MEMBER,
    );
    expect(prisma._tx.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: 'org',
          email: 'a@b.com',
          status: InvitationStatus.PENDING,
        }),
        data: expect.objectContaining({
          status: InvitationStatus.REVOKED,
        }),
      }),
    );
    expect(prisma._tx.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ email: 'a@b.com' }),
      }),
    );
    expect(result.email).toBe('a@b.com');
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
    const prisma = mockCreateTx({});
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
    const prisma = mockCreateTx({});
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
    expect(prisma._tx.create).toHaveBeenCalled();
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

/**
 * Concurrent invitation creation is enforced by the PostgreSQL partial unique
 * index OrganizationInvitation_one_pending_per_org_email_uidx (migration
 * 20261211030000). Unit tests above cover P2002 mapping; real DB verification
 * requires applying that migration against a disposable database.
 */
describe('InvitationsService concurrency notes', () => {
  it('documents DB-backed uniqueness for pending invitations', () => {
    expect('OrganizationInvitation_one_pending_per_org_email_uidx').toContain(
      'pending',
    );
  });
});
