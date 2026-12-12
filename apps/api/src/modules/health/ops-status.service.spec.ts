import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import {
  loadExpectedMigrations,
  resolveMigrationsDirectory,
} from './migration-status';
import { OpsStatusService } from './ops-status.service';

const SECRET = 'super-secret-encryption-key-value';

describe('OpsStatusService', () => {
  function build(overrides?: {
    postgres?: boolean;
    redis?: boolean;
    rows?: unknown;
    queryError?: boolean;
    encryptionKey?: string;
  }) {
    const prisma = {
      isHealthy: jest.fn().mockResolvedValue(overrides?.postgres ?? true),
      $queryRaw: overrides?.queryError
        ? jest.fn().mockRejectedValue(new Error('relation "_prisma_migrations" does not exist'))
        : jest.fn().mockResolvedValue(overrides?.rows ?? []),
    };
    const redis = {
      isHealthy: jest.fn().mockResolvedValue(overrides?.redis ?? true),
    };
    const encryptionKey =
      overrides && 'encryptionKey' in overrides ? overrides.encryptionKey : SECRET;
    const config = {
      get: jest.fn((key: string) => (key === 'encryption.key' ? encryptionKey : undefined)),
    };
    const service = new OpsStatusService(
      prisma as unknown as PrismaService,
      redis as unknown as RedisService,
      config as unknown as ConfigService,
    );
    return { service, prisma };
  }

  it('omits the encryption key and connection details', async () => {
    const { service, prisma } = build({ postgres: false, redis: true });
    const body = await service.read();
    const encoded = JSON.stringify(body);
    expect(body.encryptionKeyConfigured).toBe(true);
    expect(encoded).not.toContain(SECRET);
    expect(encoded).not.toMatch(/postgres(?:ql)?:\/\//i);
    expect(encoded).not.toMatch(/ENCRYPTION_KEY/);
    expect(encoded).not.toMatch(/password/i);
    expect(body.checks.postgres.status).toBe('down');
    expect(body.checks.redis.status).toBe('up');
    expect(body.checks.postgres.latencyMs).toBeGreaterThanOrEqual(0);
    expect(body.migrations.state).toBe('databaseUnavailable');
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(body.status).toBe('degraded');
    expect(encoded).not.toContain('inconsistent');
  });

  it('reports a migration query failure without the database error', async () => {
    const { service } = build({ postgres: true, queryError: true });
    const body = await service.read();
    const encoded = JSON.stringify(body);
    expect(body.migrations.state).toBe('unavailable');
    expect(body.status).toBe('degraded');
    expect(encoded).not.toContain('_prisma_migrations');
    expect(encoded).not.toContain('does not exist');
  });

  it('reports an unset encryption key without reading a secret', async () => {
    const { service } = build({ postgres: false, encryptionKey: '   ' });
    const body = await service.read();
    expect(body.encryptionKeyConfigured).toBe(false);
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });

  it('reports pending and up to date from the migrations shipped with this build', async () => {
    const directory = resolveMigrationsDirectory();
    expect(directory).toBeTruthy();
    const expected = loadExpectedMigrations(directory as string);
    expect(expected.length).toBeGreaterThan(1);
    const applied = expected.map((item) => ({
      migration_name: item.name,
      checksum: item.checksum,
      finished_at: new Date('2026-01-01T00:00:00.000Z'),
      rolled_back_at: null,
    }));

    const pending = await build({
      rows: applied.slice(0, -1),
    }).service.read();
    expect(pending.migrations.state).toBe('pending');
    expect(pending.migrations.pendingCount).toBe(1);
    expect(pending.migrations.failedCount).toBe(0);
    expect(pending.status).toBe('degraded');

    const mismatched = applied.map((row, index) =>
      index === 0 ? { ...row, checksum: `${row.checksum}ff` } : row,
    );
    const drifted = await build({ rows: mismatched }).service.read();
    expect(drifted.migrations.state).toBe('inconsistent');
    expect(drifted.migrations.checksumMismatchCount).toBe(1);
    expect(drifted.status).toBe('degraded');

    const current = await build({ rows: applied }).service.read();
    expect(current.migrations).toEqual({
      state: 'upToDate',
      pendingCount: 0,
      failedCount: 0,
      rolledBackCount: 0,
      checksumMismatchCount: 0,
      missingLocalCount: 0,
    });
    expect(current.status).toBe('ok');
    const encoded = JSON.stringify(current);
    for (const item of expected) {
      expect(encoded).not.toContain(item.name);
      expect(encoded).not.toContain(item.checksum);
    }
  });

  it('marks failed migration rows as failed when PostgreSQL is up', async () => {
    const { service, prisma } = build({
      postgres: true,
      redis: true,
      rows: [
        {
          migration_name: '99999999999999_failed_probe',
          checksum: 'abc',
          finished_at: null,
          rolled_back_at: null,
        },
      ],
    });
    const body = await service.read();
    expect(prisma.$queryRaw).toHaveBeenCalled();
    expect(body.migrations.state).toBe('failed');
    expect(body.migrations.failedCount).toBeGreaterThanOrEqual(1);
    expect(body.status).toBe('degraded');
    expect(JSON.stringify(body)).not.toContain('99999999999999_failed_probe');
  });
});
