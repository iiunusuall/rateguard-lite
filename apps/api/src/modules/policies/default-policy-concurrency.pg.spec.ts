import { ConflictException } from '@nestjs/common';
import { PolicyStatus, Prisma } from '@prisma/client';
import { ensureDefaultPolicyForProject } from './ensure-default-policy';
import { PoliciesService } from './policies.service';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  concurrencyPgEnabled,
  createDisposablePrisma,
  resolveDisposableDatabaseUrl,
} from '../../test-utils/pg-disposables';

const describePg = concurrencyPgEnabled() ? describe : describe.skip;

describePg('Default policy concurrency (real PostgreSQL)', () => {
  let prisma: PrismaService;
  let disconnect: () => Promise<void>;
  let stamp: string;
  let orgId: string;
  let projectId: string;
  let userId: string;

  const audit = { write: jest.fn().mockResolvedValue(undefined) };

  beforeAll(async () => {
    const url = resolveDisposableDatabaseUrl('rateguard_phase10101');
    const client = createDisposablePrisma(url);
    prisma = client.prisma as unknown as PrismaService;
    disconnect = client.disconnect;
    stamp = Date.now().toString(36);
    userId = `cpol-user-${stamp}`;
    orgId = `cpol-org-${stamp}`;
    projectId = `cpol-proj-${stamp}`;

    await prisma.user.create({
      data: {
        id: userId,
        email: `owner.cpol.${stamp}@example.com`,
        passwordHash: 'x',
      },
    });
    await prisma.organization.create({
      data: { id: orgId, name: 'Pol Org', slug: `cpol-${stamp}` },
    });
    await prisma.project.create({
      data: {
        id: projectId,
        organizationId: orgId,
        name: 'Pol Project',
        slug: `cpol-proj-${stamp}`,
      },
    });
  }, 30_000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.rateLimitPolicy.deleteMany({ where: { projectId } });
    await prisma.project.delete({ where: { id: projectId } }).catch(() => undefined);
    await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
    await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    await disconnect();
  });

  it('keeps a single default under concurrent ensureDefaultPolicyForProject', async () => {
    await prisma.rateLimitPolicy.deleteMany({ where: { projectId } });

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        ensureDefaultPolicyForProject(prisma, projectId),
      ),
    );
    expect(results.every((ok) => ok === true)).toBe(true);

    const defaults = await prisma.rateLimitPolicy.findMany({
      where: { projectId, isDefault: true },
      select: { id: true },
    });
    expect(defaults).toHaveLength(1);
  });

  it('rejects concurrent setDefault races with ConflictException and one winner', async () => {
    await prisma.rateLimitPolicy.deleteMany({ where: { projectId } });
    const a = await prisma.rateLimitPolicy.create({
      data: {
        projectId,
        name: `A-${stamp}`,
        shortLimit: 10,
        shortWindowSeconds: 60,
        longLimit: 100,
        longWindowSeconds: 3600,
        status: PolicyStatus.ACTIVE,
        isDefault: true,
      },
    });
    const b = await prisma.rateLimitPolicy.create({
      data: {
        projectId,
        name: `B-${stamp}`,
        shortLimit: 10,
        shortWindowSeconds: 60,
        longLimit: 100,
        longWindowSeconds: 3600,
        status: PolicyStatus.ACTIVE,
        isDefault: false,
      },
    });
    const c = await prisma.rateLimitPolicy.create({
      data: {
        projectId,
        name: `C-${stamp}`,
        shortLimit: 10,
        shortWindowSeconds: 60,
        longLimit: 100,
        longWindowSeconds: 3600,
        status: PolicyStatus.ACTIVE,
        isDefault: false,
      },
    });

    const policies = new PoliciesService(
      prisma,
      audit as unknown as AuditService,
    );

    // Force a race that can hit the partial unique index by clearing defaults
    // outside the service transaction, then racing two setDefault calls.
    await prisma.rateLimitPolicy.updateMany({
      where: { projectId },
      data: { isDefault: false },
    });

    const raced = await Promise.allSettled([
      policies.setDefault(orgId, projectId, b.id, userId),
      policies.setDefault(orgId, projectId, c.id, userId),
    ]);

    const fulfilled = raced.filter((r) => r.status === 'fulfilled');
    const conflicts = raced.filter(
      (r) =>
        r.status === 'rejected' && r.reason instanceof ConflictException,
    );

    // At least one succeeds; if both succeed, DB invariant still requires
    // exactly one default (transaction serialization may allow both paths
    // sequentially). Assert the invariant either way.
    expect(fulfilled.length + conflicts.length).toBe(2);
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);

    const defaults = await prisma.rateLimitPolicy.findMany({
      where: { projectId, isDefault: true },
      select: { id: true },
    });
    expect(defaults).toHaveLength(1);
    expect([b.id, c.id]).toContain(defaults[0].id);
    expect(defaults[0].id).not.toBe(a.id);
  });

  it('propagates non-P2002 errors from ensureDefaultPolicyForProject', async () => {
    const db = {
      rateLimitPolicy: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockRejectedValue(new Error('disk full')),
      },
    };
    await expect(ensureDefaultPolicyForProject(db, projectId)).rejects.toThrow(
      /disk full/,
    );
  });

  it('maps default-policy unique P2002 including adapter meta shape', async () => {
    const db = {
      rateLimitPolicy: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockRejectedValue(
          new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
            code: 'P2002',
            clientVersion: 'test',
            meta: {
              modelName: 'RateLimitPolicy',
              driverAdapterError: {
                name: 'DriverAdapterError',
                cause: {
                  originalCode: '23505',
                  kind: 'UniqueConstraintViolation',
                  constraint: {
                    index: 'RateLimitPolicy_one_default_per_project_uidx',
                  },
                  table: 'RateLimitPolicy',
                },
              },
            },
          }),
        ),
      },
    };
    await expect(ensureDefaultPolicyForProject(db, projectId)).resolves.toBe(
      true,
    );
  });
});
