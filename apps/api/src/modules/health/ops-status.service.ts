import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { HealthCheckState, OpsStatusResponse } from '@rateguard/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import * as migrationStatus from './migration-status';
import type { MigrationRecord } from './migration-status';

type TimedCheck = {
  status: HealthCheckState;
  latencyMs: number;
};

@Injectable()
export class OpsStatusService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
  ) {}

  async read(): Promise<OpsStatusResponse> {
    const [postgres, redis] = await Promise.all([
      this.timed(() => this.prisma.isHealthy()),
      this.timed(() => this.redis.isHealthy()),
    ]);
    const directory =
      postgres.status === 'up'
        ? migrationStatus.resolveMigrationsDirectory()
        : null;
    const migrations = await migrationStatus.selectMigrationAssessment({
      postgresUp: postgres.status === 'up',
      directory,
      load: () => this.loadMigrations(directory as string),
    });
    const status =
      postgres.status === 'up' &&
      redis.status === 'up' &&
      migrations.state === 'upToDate'
        ? 'ok'
        : 'degraded';

    return {
      status,
      checks: { postgres, redis },
      migrations,
      encryptionKeyConfigured: this.encryptionKeyConfigured(),
      timestamp: new Date().toISOString(),
    };
  }

  private encryptionKeyConfigured(): boolean {
    const key = this.config.get<string>('encryption.key');
    return typeof key === 'string' && key.trim().length > 0;
  }

  private async loadMigrations(directory: string) {
    const expected = migrationStatus.loadExpectedMigrations(directory);
    const rows = await this.prisma.$queryRaw<MigrationRecord[]>`
      SELECT migration_name, checksum, finished_at, rolled_back_at
      FROM "_prisma_migrations"
    `;
    return migrationStatus.assessMigrations(expected, rows);
  }

  private async timed(check: () => Promise<boolean>): Promise<TimedCheck> {
    const started = Date.now();
    let ok = false;
    try {
      ok = await check();
    } catch {
      ok = false;
    }
    return {
      status: ok ? 'up' : 'down',
      latencyMs: Math.max(0, Date.now() - started),
    };
  }
}
