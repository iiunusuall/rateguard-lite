import { readFileSync } from 'fs';
import { resolve } from 'path';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

/**
 * Resolve a disposable DATABASE_URL for concurrency / migration probes.
 * Refuses rateguard_lite and any URL that does not name an explicit disposable DB.
 */
export function resolveDisposableDatabaseUrl(
  disposableName = 'rateguard_phase10101',
): string {
  const fromEnv = process.env.DATABASE_URL?.trim();
  let url = fromEnv;
  if (!url) {
    const envPath = resolve(__dirname, '../../../../.env');
    const line = readFileSync(envPath, 'utf8')
      .split(/\r?\n/)
      .find((row) => row.startsWith('DATABASE_URL='));
    if (!line) {
      throw new Error('DATABASE_URL is not configured');
    }
    url = line.slice('DATABASE_URL='.length).trim().replace(/^"|"$/g, '');
  }
  const rewritten = url.includes(disposableName)
    ? url
    : url.replace('/rateguard_lite', `/${disposableName}`);
  if (
    rewritten.includes('rateguard_lite') ||
    !rewritten.includes(disposableName)
  ) {
    throw new Error(
      `Refusing non-disposable database (expected ${disposableName})`,
    );
  }
  return rewritten;
}

export function createDisposablePrisma(databaseUrl: string): {
  prisma: PrismaClient;
  pool: Pool;
  disconnect: () => Promise<void>;
} {
  const pool = new Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 5000,
    max: 10,
  });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  return {
    prisma,
    pool,
    disconnect: async () => {
      await prisma.$disconnect().catch(() => undefined);
      await pool.end().catch(() => undefined);
    },
  };
}

export function concurrencyPgEnabled(): boolean {
  return process.env.RATEGUARD_PG_CONCURRENCY === '1';
}
