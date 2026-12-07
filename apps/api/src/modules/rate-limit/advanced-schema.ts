import { Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

const logger = new Logger('AdvancedRateLimitSchema');

let cachedReady: boolean | null = null;

export function isMissingAdvancedRateLimitSchemaError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2021' || error.code === 'P2022') {
      const haystack = `${error.message} ${JSON.stringify(error.meta ?? {})}`.toLowerCase();
      return (
        haystack.includes('ratelimitrule') ||
        haystack.includes('extrawindows') ||
        haystack.includes('burstlimit') ||
        haystack.includes('quotalimit') ||
        haystack.includes('ratelimitrulescope')
      );
    }
    return false;
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    const mentions =
      msg.includes('ratelimitrule') ||
      msg.includes('extrawindows') ||
      msg.includes('burstlimit') ||
      msg.includes('quotalimit');
    const missing =
      msg.includes('does not exist') ||
      msg.includes('undefined column') ||
      msg.includes('no such table');
    return mentions && missing;
  }
  return false;
}

export async function isAdvancedRateLimitSchemaReady(
  prisma: PrismaService,
): Promise<boolean> {
  if (cachedReady !== null) {
    return cachedReady;
  }
  try {
    await prisma.$queryRawUnsafe(
      `SELECT "extraWindows", "burstLimit", "quotaLimit" FROM "RateLimitPolicy" WHERE false`,
    );
    await prisma.$queryRawUnsafe(
      `SELECT 1 FROM "RateLimitRule" WHERE false`,
    );
    cachedReady = true;
  } catch (error: unknown) {
    if (isMissingAdvancedRateLimitSchemaError(error)) {
      cachedReady = false;
      logger.warn(
        'Phase 7 advanced rate-limit schema is not applied; using dual-window policies only.',
      );
    } else if (
      error instanceof Error &&
      (error.message.toLowerCase().includes('does not exist') ||
        error.message.toLowerCase().includes('undefined column'))
    ) {
      cachedReady = false;
      logger.warn(
        'Phase 7 advanced rate-limit schema is not applied; using dual-window policies only.',
      );
    } else {
      throw error;
    }
  }
  return cachedReady === true;
}

export function resetAdvancedRateLimitSchemaCacheForTests(): void {
  cachedReady = null;
}

/** Safe policy scalars when Phase 7 columns are absent. */
export const POLICY_BASE_SELECT = {
  id: true,
  projectId: true,
  name: true,
  description: true,
  shortLimit: true,
  shortWindowSeconds: true,
  longLimit: true,
  longWindowSeconds: true,
  status: true,
  isDefault: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const POLICY_ADVANCED_SELECT = {
  ...POLICY_BASE_SELECT,
  extraWindows: true,
  burstLimit: true,
  burstWindowSeconds: true,
  quotaLimit: true,
  quotaPeriodSeconds: true,
} as const;

/** Prisma select that matches applied migrations (avoids SELECT of missing columns). */
export function policySelect(advancedReady: boolean) {
  return advancedReady ? POLICY_ADVANCED_SELECT : POLICY_BASE_SELECT;
}
