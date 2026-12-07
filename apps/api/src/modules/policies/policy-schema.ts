import { Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

const logger = new Logger('PolicySchema');

/** Cached probe: Phase 2 RateLimitPolicy table + ApiKey.policyId column. */
let cachedReady: boolean | null = null;

export function isMissingPolicySchemaError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2021' || error.code === 'P2022') {
      const haystack = `${error.message} ${JSON.stringify(error.meta ?? {})}`.toLowerCase();
      return (
        haystack.includes('ratelimitpolicy') ||
        haystack.includes('policyid') ||
        haystack.includes('policy_status')
      );
    }
    return false;
  }

  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    // Narrow string match: only policy-related missing relations/columns.
    const mentionsPolicy =
      msg.includes('ratelimitpolicy') || msg.includes('"policyid"') || msg.includes('policyid');
    const missing =
      msg.includes('does not exist') ||
      msg.includes('no such table') ||
      msg.includes('undefined column');
    return mentionsPolicy && missing;
  }

  return false;
}

export async function isPolicySchemaReady(
  prisma: PrismaService,
): Promise<boolean> {
  if (cachedReady !== null) {
    return cachedReady;
  }

  try {
    await prisma.$queryRawUnsafe(
      `SELECT 1 FROM "RateLimitPolicy" WHERE false`,
    );
    await prisma.$queryRawUnsafe(
      `SELECT "policyId" FROM "ApiKey" WHERE false`,
    );
    cachedReady = true;
  } catch (error: unknown) {
    if (isMissingPolicySchemaError(error) || isRawMissingRelation(error)) {
      cachedReady = false;
      logger.warn(
        'Phase 2 policy schema is not applied; using legacy ApiKey limits path.',
      );
    } else {
      // Unexpected probe failure: do not cache forever; rethrow for caller visibility.
      logger.error(
        `Unexpected error while probing policy schema: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw error;
    }
  }

  return cachedReady === true;
}

function isRawMissingRelation(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const msg = error.message.toLowerCase();
  return (
    (msg.includes('ratelimitpolicy') || msg.includes('policyid')) &&
    (msg.includes('does not exist') || msg.includes('undefined column'))
  );
}

/** Explicit ApiKey scalars excluding policyId (safe when column is absent). */
export const API_KEY_SELECT_WITHOUT_POLICY = {
  id: true,
  userId: true,
  projectId: true,
  name: true,
  keyPrefix: true,
  keyHash: true,
  status: true,
  requestsPerMinute: true,
  requestsPerDay: true,
  expiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export type ApiKeyRowWithoutPolicy = {
  id: string;
  userId: string;
  projectId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  status: import('@prisma/client').ApiKeyStatus;
  requestsPerMinute: number;
  requestsPerDay: number;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export function withNullPolicyId(
  row: ApiKeyRowWithoutPolicy,
): ApiKeyRowWithoutPolicy & { policyId: null } {
  return { ...row, policyId: null };
}

/** Test-only helper to reset the probe cache. */
export function resetPolicySchemaCacheForTests(): void {
  cachedReady = null;
}
