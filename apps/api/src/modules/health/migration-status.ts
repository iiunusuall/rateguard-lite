import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { OpsMigrationState } from '@rateguard/shared';

export type ExpectedMigration = {
  name: string;
  checksum: string;
};

export type MigrationRecord = {
  migration_name: string;
  checksum: string;
  finished_at: Date | string | null;
  rolled_back_at: Date | string | null;
};

export type MigrationAssessment = {
  state: OpsMigrationState;
  pendingCount: number;
  failedCount: number;
  rolledBackCount: number;
  checksumMismatchCount: number;
  missingLocalCount: number;
};

const ZERO_COUNTS = {
  pendingCount: 0,
  failedCount: 0,
  rolledBackCount: 0,
  checksumMismatchCount: 0,
  missingLocalCount: 0,
};

/** Inspection did not finish. This is not a checksum or history mismatch. */
export function unreadMigrationInspection(
  reason: 'database' | 'files',
): MigrationAssessment {
  return {
    state: reason === 'database' ? 'databaseUnavailable' : 'unavailable',
    ...ZERO_COUNTS,
  };
}

/**
 * Choose the migration payload after a read attempt.
 * A thrown load is an inspection failure and its message is discarded.
 */
export async function selectMigrationAssessment(input: {
  postgresUp: boolean;
  directory: string | null;
  load: () => Promise<MigrationAssessment>;
}): Promise<MigrationAssessment> {
  if (!input.postgresUp) return unreadMigrationInspection('database');
  if (!input.directory) return unreadMigrationInspection('files');
  try {
    return await input.load();
  } catch {
    return unreadMigrationInspection('files');
  }
}

function isApplied(row: MigrationRecord): boolean {
  return row.finished_at != null && row.rolled_back_at == null;
}

function isFailed(row: MigrationRecord): boolean {
  return row.finished_at == null && row.rolled_back_at == null;
}

type MigrationHistory = {
  appliedChecksums: string[];
  failed: boolean;
  rolledBack: boolean;
};

/**
 * Compare the migrations shipped with this build to every `_prisma_migrations` row.
 * An unresolved failed row stays failed even if another row for that name succeeded.
 * A rolled-back row followed by a successful apply is applied.
 * Failed wins the summary state, then checksum drift or a database row with no local file.
 */
export function assessMigrations(
  expected: ExpectedMigration[],
  rows: MigrationRecord[],
): MigrationAssessment {
  const history = new Map<string, MigrationHistory>();
  const record = (name: string): MigrationHistory => {
    const current = history.get(name);
    if (current) return current;
    const created: MigrationHistory = {
      appliedChecksums: [],
      failed: false,
      rolledBack: false,
    };
    history.set(name, created);
    return created;
  };

  for (const row of rows) {
    const item = record(row.migration_name);
    if (isFailed(row)) item.failed = true;
    else if (row.rolled_back_at != null) item.rolledBack = true;
    else if (isApplied(row)) item.appliedChecksums.push(row.checksum);
  }

  const expectedNames = new Set(expected.map((item) => item.name));
  let pendingCount = 0;
  let failedCount = 0;
  let rolledBackCount = 0;
  let checksumMismatchCount = 0;
  let missingLocalCount = 0;

  for (const item of expected) {
    const row = history.get(item.name);
    if (row && row.appliedChecksums.length > 0) {
      if (row.appliedChecksums.some((checksum) => checksum !== item.checksum)) {
        checksumMismatchCount += 1;
      }
    } else if (row?.rolledBack && !row.failed) {
      rolledBackCount += 1;
    } else if (!row?.failed) {
      pendingCount += 1;
    }
  }

  for (const [name, row] of history) {
    if (row.failed) failedCount += 1;
    if (!expectedNames.has(name)) missingLocalCount += 1;
  }

  let state: OpsMigrationState;
  if (failedCount > 0) state = 'failed';
  else if (
    checksumMismatchCount > 0 ||
    missingLocalCount > 0 ||
    expected.length === 0
  ) {
    state = 'inconsistent';
  } else if (pendingCount > 0) state = 'pending';
  else if (rolledBackCount > 0) state = 'rolledBack';
  else state = 'upToDate';

  return {
    state,
    pendingCount,
    failedCount,
    rolledBackCount,
    checksumMismatchCount,
    missingLocalCount,
  };
}

export function loadExpectedMigrations(directory: string): ExpectedMigration[] {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => existsSync(join(directory, name, 'migration.sql')))
    .sort()
    .map((name) => ({
      name,
      checksum: createHash('sha256')
        .update(readFileSync(join(directory, name, 'migration.sql')))
        .digest('hex'),
    }));
}

/** Directory that contains Prisma's migration_lock.toml. Never returned to clients. */
export function resolveMigrationsDirectory(): string | null {
  const candidates = [
    resolve(process.cwd(), 'prisma/migrations'),
    resolve(process.cwd(), 'apps/api/prisma/migrations'),
    resolve(__dirname, '../../../prisma/migrations'),
    resolve(__dirname, '../../../../apps/api/prisma/migrations'),
  ];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'migration_lock.toml'))) return candidate;
  }
  return null;
}
