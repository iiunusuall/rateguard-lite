import type { MembershipRole } from '@rateguard/shared';

export type GettingStartedStepId =
  | 'session'
  | 'organization'
  | 'project'
  | 'upstream'
  | 'bearer'
  | 'apiKey'
  | 'request'
  | 'analytics';

export type GettingStartedStep = {
  id: GettingStartedStepId;
  required: boolean;
  complete: boolean;
  /** Hide actions the caller cannot perform. */
  showAction: boolean;
};

export type GettingStartedInput = {
  signedIn: boolean;
  organizationCount: number;
  projectCount: number;
  upstreamCount: number;
  bearerConfigured: boolean;
  apiKeyCount: number;
  /** True when analytics overview reports at least one gateway event. */
  hasTraffic: boolean;
  role: MembershipRole | undefined;
};

const MANAGERS = new Set<MembershipRole>(['OWNER', 'ADMIN']);

export function canManageUpstreamAuth(role: MembershipRole | undefined): boolean {
  return role != null && MANAGERS.has(role);
}

export function canViewProjectAnalytics(
  role: MembershipRole | undefined,
): boolean {
  return role != null && MANAGERS.has(role);
}

export function buildGettingStartedSteps(
  input: GettingStartedInput,
): GettingStartedStep[] {
  const analytics = canViewProjectAnalytics(input.role);
  const auth = canManageUpstreamAuth(input.role);
  const hasOrg = input.organizationCount > 0;
  const hasProject = input.projectCount > 0;
  const hasUpstream = input.upstreamCount > 0;
  const hasKey = input.apiKeyCount > 0;

  return [
    {
      id: 'session',
      required: true,
      complete: input.signedIn,
      showAction: false,
    },
    {
      id: 'organization',
      required: true,
      complete: hasOrg,
      showAction: !hasOrg,
    },
    {
      id: 'project',
      required: true,
      complete: hasProject,
      showAction: hasOrg && !hasProject,
    },
    {
      id: 'upstream',
      required: true,
      complete: hasUpstream,
      showAction: hasProject && !hasUpstream,
    },
    {
      id: 'bearer',
      required: false,
      complete: input.bearerConfigured,
      showAction: auth && hasUpstream && !input.bearerConfigured,
    },
    {
      id: 'apiKey',
      required: true,
      complete: hasKey,
      showAction: hasProject && !hasKey,
    },
    {
      id: 'request',
      required: analytics,
      complete: analytics && input.hasTraffic,
      showAction: hasKey,
    },
    {
      id: 'analytics',
      required: analytics,
      complete: analytics && input.hasTraffic,
      showAction: analytics && input.hasTraffic,
    },
  ];
}

export function isRequiredSetupComplete(steps: GettingStartedStep[]): boolean {
  return steps.filter((step) => step.required).every((step) => step.complete);
}

export type GatewayQuickstartExamples = {
  curl: string;
  success: string;
  rateLimited: string;
  infrastructure: string;
};

/**
 * Examples match the live gateway contract:
 * X-API-Key, proxied path after /v1/gateway/{slug}, 429 policy denial, 503 Redis fail-closed.
 * The raw key placeholder is never a stored secret.
 */
export function buildGatewayQuickstartExamples(input: {
  apiBase: string;
  slug: string;
}): GatewayQuickstartExamples {
  const base = input.apiBase.replace(/\/$/, '');
  const slug = input.slug.trim() || 'your-upstream';
  const url = `${base}/v1/gateway/${slug}/users/123`;
  return {
    curl: `curl -sS -H "X-API-Key: YOUR_API_KEY" "${url}"`,
    success:
      'A successful call returns the upstream status and body. RateGuard does not wrap a 2xx upstream response.',
    rateLimited: JSON.stringify(
      {
        statusCode: 429,
        error: 'Too Many Requests',
        message: 'Rate limit exceeded',
        deniedBy: 'minute',
      },
      null,
      2,
    ),
    infrastructure: JSON.stringify(
      {
        statusCode: 503,
        error: 'Service Unavailable',
        message: 'Rate limiting temporarily unavailable. Try again later.',
      },
      null,
      2,
    ),
  };
}
