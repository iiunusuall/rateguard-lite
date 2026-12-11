import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InvitationStatus, OrgRole, Prisma } from '@prisma/client';
import { InvitationsService } from './invitations.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  concurrencyPgEnabled,
  createDisposablePrisma,
  resolveDisposableDatabaseUrl,
} from '../../test-utils/pg-disposables';

const describePg = concurrencyPgEnabled() ? describe : describe.skip;

describePg('Invitation concurrency (real PostgreSQL)', () => {
  let prisma: PrismaService;
  let disconnect: () => Promise<void>;
  let stamp: string;
  let userId: string;
  let orgA: string;
  let orgB: string;

  const audit = { write: jest.fn().mockResolvedValue(undefined) };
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

  function service() {
    return new InvitationsService(
      prisma,
      audit as unknown as AuditService,
      config as unknown as ConfigService,
      mail as unknown as MailService,
    );
  }

  beforeAll(async () => {
    const url = resolveDisposableDatabaseUrl('rateguard_phase10101');
    const client = createDisposablePrisma(url);
    prisma = client.prisma as unknown as PrismaService;
    disconnect = client.disconnect;
    stamp = Date.now().toString(36);
    userId = `cinv-user-${stamp}`;
    orgA = `cinv-org-a-${stamp}`;
    orgB = `cinv-org-b-${stamp}`;

    await prisma.user.create({
      data: {
        id: userId,
        email: `owner.cinv.${stamp}@example.com`,
        passwordHash: 'x',
      },
    });
    await prisma.organization.createMany({
      data: [
        { id: orgA, name: 'A', slug: `cinv-a-${stamp}` },
        { id: orgB, name: 'B', slug: `cinv-b-${stamp}` },
      ],
    });
  }, 30_000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.organizationInvitation.deleteMany({
      where: { organizationId: { in: [orgA, orgB] } },
    });
    await prisma.organization.deleteMany({
      where: { id: { in: [orgA, orgB] } },
    });
    await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    await disconnect();
  });

  it('allows only one PENDING invite under concurrent normalized-email creates', async () => {
    const email = `Race.${stamp}@Example.COM`;
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        service().create(orgA, userId, OrgRole.OWNER, email, OrgRole.MEMBER),
      ),
    );

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const conflicts = results.filter(
      (r) =>
        r.status === 'rejected' && r.reason instanceof ConflictException,
    );
    expect(fulfilled.length).toBe(1);
    expect(conflicts.length).toBe(7);

    const pending = await prisma.organizationInvitation.findMany({
      where: {
        organizationId: orgA,
        status: InvitationStatus.PENDING,
        email: 'race.' + stamp + '@example.com',
      },
    });
    expect(pending).toHaveLength(1);
  });

  it('allows the same normalized email as PENDING in a different organization', async () => {
    const email = `race.${stamp}@example.com`;
    await expect(
      service().create(orgB, userId, OrgRole.OWNER, `  RACE.${stamp}@Example.COM `, OrgRole.MEMBER),
    ).resolves.toMatchObject({ email });

    const rows = await prisma.organizationInvitation.findMany({
      where: {
        status: InvitationStatus.PENDING,
        email,
      },
    });
    expect(new Set(rows.map((row) => row.organizationId))).toEqual(
      new Set([orgA, orgB]),
    );
  });

  it('propagates unrelated Prisma P2002 from the create path', async () => {
    const fake = {
      membership: { findFirst: jest.fn().mockResolvedValue(null) },
      organization: {
        findUnique: jest.fn().mockResolvedValue({ id: orgA, name: 'A' }),
      },
      $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          organizationInvitation: {
            updateMany: jest.fn().mockResolvedValue({ count: 0 }),
            findFirst: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockRejectedValue(
              new Prisma.PrismaClientKnownRequestError('Unique failed', {
                code: 'P2002',
                clientVersion: 'test',
                meta: {
                  modelName: 'OrganizationInvitation',
                  driverAdapterError: {
                    name: 'DriverAdapterError',
                    cause: {
                      originalCode: '23505',
                      kind: 'UniqueConstraintViolation',
                      constraint: {
                        index: 'OrganizationInvitation_tokenHash_key',
                      },
                      table: 'OrganizationInvitation',
                    },
                  },
                },
              }),
            ),
          },
        }),
      ),
    };

    await expect(
      new InvitationsService(
        fake as unknown as PrismaService,
        audit as unknown as AuditService,
        config as unknown as ConfigService,
        mail as unknown as MailService,
      ).create(orgA, userId, OrgRole.OWNER, `tok.${stamp}@example.com`, OrgRole.MEMBER),
    ).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
  });
});
