import { PolicyStatus, Prisma } from '@prisma/client';

export const DEFAULT_SHORT_LIMIT = 60;
export const DEFAULT_SHORT_WINDOW_SECONDS = 60;
export const DEFAULT_LONG_LIMIT = 10000;
export const DEFAULT_LONG_WINDOW_SECONDS = 86400;

export function buildDefaultPolicyCreate(
  projectId: string,
): Prisma.RateLimitPolicyCreateWithoutProjectInput & { projectId: string } {
  return {
    projectId,
    name: 'Default',
    description: 'Project default rate limit policy',
    shortLimit: DEFAULT_SHORT_LIMIT,
    shortWindowSeconds: DEFAULT_SHORT_WINDOW_SECONDS,
    longLimit: DEFAULT_LONG_LIMIT,
    longWindowSeconds: DEFAULT_LONG_WINDOW_SECONDS,
    status: PolicyStatus.ACTIVE,
    isDefault: true,
  };
}

export const POLICY_MUTATION_ROLES = ['OWNER', 'ADMIN', 'MEMBER'] as const;
