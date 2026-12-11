import { Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { buildDefaultPolicyCreate } from './policy.defaults';
import { isMissingPolicySchemaError } from './policy-schema';

type PolicyDb = {
  rateLimitPolicy: {
    findFirst: (args: {
      where: { projectId: string; isDefault: boolean };
      select?: { id: true };
    }) => Promise<{ id: string } | null>;
    create: (args: {
      data: Prisma.RateLimitPolicyUncheckedCreateInput;
      select?: { id: true };
    }) => Promise<unknown>;
  };
};

const logger = new Logger('EnsureDefaultPolicy');

function isDefaultPolicyUniqueConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

/**
 * Creates a project default RateLimitPolicy when the Phase 2 schema is present.
 * No-ops only for expected missing-table/column errors (P2021/P2022 policy-related).
 * Concurrent creators racing the partial unique index are treated as success (P2002).
 * Unexpected database errors are rethrown.
 */
export async function ensureDefaultPolicyForProject(
  db: PolicyDb,
  projectId: string,
): Promise<boolean> {
  try {
    const existing = await db.rateLimitPolicy.findFirst({
      where: { projectId, isDefault: true },
      // Avoid selecting Phase 7 columns before migration 20260322070000 is applied.
      select: { id: true },
    });
    if (existing) {
      return true;
    }

    const defaults = buildDefaultPolicyCreate(projectId);
    await db.rateLimitPolicy.create({
      data: {
        projectId: defaults.projectId,
        name: defaults.name,
        description: defaults.description,
        shortLimit: defaults.shortLimit,
        shortWindowSeconds: defaults.shortWindowSeconds,
        longLimit: defaults.longLimit,
        longWindowSeconds: defaults.longWindowSeconds,
        status: defaults.status,
        isDefault: defaults.isDefault,
      },
      select: { id: true },
    });
    return true;
  } catch (error: unknown) {
    if (isMissingPolicySchemaError(error)) {
      logger.warn(
        `Skipping default policy for project ${projectId}: RateLimitPolicy schema is not applied yet.`,
      );
      return false;
    }
    // Another request won the default-policy race (RG-2026-11 partial unique index).
    if (isDefaultPolicyUniqueConflict(error)) {
      return true;
    }
    logger.error(
      `Unexpected error creating default policy for project ${projectId}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    throw error;
  }
}
