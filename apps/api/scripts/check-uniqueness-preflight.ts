/**
 * Read-only preflight for migration 20261211030000.
 * Prints duplicate default policies / pending invitations without mutating data.
 *
 * Usage (from apps/api, with DATABASE_URL set or root .env loaded):
 *   npx tsx scripts/check-uniqueness-preflight.ts
 */
import { config as loadEnv } from 'dotenv';
import { resolve } from 'path';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

loadEnv({ path: resolve(__dirname, '../../../.env') });
loadEnv({ path: resolve(__dirname, '../.env') });

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}

const pool = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

async function main() {
  const dupPolicies = await prisma.$queryRaw<
    Array<{ projectId: string; cnt: number; ids: string[] }>
  >`
    SELECT "projectId", COUNT(*)::int AS cnt, array_agg("id") AS ids
    FROM "RateLimitPolicy"
    WHERE "isDefault" = true
    GROUP BY "projectId"
    HAVING COUNT(*) > 1
  `;

  const dupInvites = await prisma.$queryRaw<
    Array<{
      organizationId: string;
      email: string;
      cnt: number;
      ids: string[];
    }>
  >`
    SELECT "organizationId", "email", COUNT(*)::int AS cnt, array_agg("id") AS ids
    FROM "OrganizationInvitation"
    WHERE "status" = 'PENDING'
    GROUP BY "organizationId", "email"
    HAVING COUNT(*) > 1
  `;

  console.log(
    JSON.stringify(
      {
        duplicateDefaultPolicies: dupPolicies,
        duplicatePendingInvitations: dupInvites,
        blocked: dupPolicies.length > 0 || dupInvites.length > 0,
      },
      null,
      2,
    ),
  );

  if (dupPolicies.length > 0 || dupInvites.length > 0) {
    process.exitCode = 2;
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
