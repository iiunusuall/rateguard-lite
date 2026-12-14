/**
 * Shared contracts for RateGuard Lite.
 */

export const RATEGUARD_SERVICE_NAME = 'rateguard-lite' as const;

export const SESSION_COOKIE_NAME = 'rg_session' as const;

export type HealthStatus = 'ok' | 'degraded';

export type HealthCheckState = 'up' | 'down';

export type HealthResponse = {
  status: HealthStatus;
  service: typeof RATEGUARD_SERVICE_NAME;
  checks: {
    postgres: HealthCheckState;
    redis: HealthCheckState;
  };
  timestamp: string;
};

export type OpsDependencyCheck = {
  status: HealthCheckState;
  latencyMs: number;
};

/** Read-only comparison of on-disk Prisma migrations with `_prisma_migrations`. */
export type OpsMigrationState =
  | 'upToDate'
  | 'pending'
  | 'rolledBack'
  | 'failed'
  | 'inconsistent'
  | 'databaseUnavailable'
  | 'unavailable';

export type OpsStatusResponse = {
  status: HealthStatus;
  checks: {
    postgres: OpsDependencyCheck;
    redis: OpsDependencyCheck;
  };
  migrations: {
    state: OpsMigrationState;
    pendingCount: number;
    failedCount: number;
    rolledBackCount: number;
    checksumMismatchCount: number;
    missingLocalCount: number;
  };
  encryptionKeyConfigured: boolean;
  timestamp: string;
};

/**
 * Organization audit actions the API already writes.
 * Login, registration, and password-reset events are user-scoped and stay off this list.
 */
export const ORG_AUDIT_ACTIONS = [
  'ORG_CREATED',
  'ORG_UPDATED',
  'MEMBER_ADDED',
  'MEMBER_REMOVED',
  'MEMBER_ROLE_CHANGED',
  'INVITATION_CREATED',
  'INVITATION_RESENT',
  'INVITATION_REVOKED',
  'INVITATION_ACCEPTED',
  'INVITATION_EMAIL_SENT',
  'INVITATION_EMAIL_FAILED',
  'PROJECT_CREATED',
  'PROJECT_UPDATED',
  'POLICY_CREATED',
  'POLICY_UPDATED',
  'POLICY_ACTIVATED',
  'POLICY_DEACTIVATED',
  'POLICY_SET_DEFAULT',
  'POLICY_DELETED',
  'UPSTREAM_CREATED',
  'UPSTREAM_UPDATED',
  'UPSTREAM_ACTIVATED',
  'UPSTREAM_DEACTIVATED',
  'UPSTREAM_DELETED',
  'WEBHOOK_CREATED',
  'WEBHOOK_UPDATED',
  'WEBHOOK_SECRET_ROTATED',
  'WEBHOOK_DELETED',
  'WEBHOOK_TEST_SENT',
  'API_KEY_CREATED',
  'API_KEY_UPDATED',
  'API_KEY_REVOKED',
  'API_KEY_ROTATED',
  'RATE_LIMIT_RULE_CREATED',
  'RATE_LIMIT_RULE_DELETED',
] as const;

export type OrgAuditAction = (typeof ORG_AUDIT_ACTIONS)[number];

export const ORG_AUDIT_ENTITY_TYPES = [
  'Organization',
  'Membership',
  'OrganizationInvitation',
  'Project',
  'RateLimitPolicy',
  'Upstream',
  'ProjectWebhook',
  'ApiKey',
  'RateLimitRule',
] as const;

export type OrgAuditEntityType = (typeof ORG_AUDIT_ENTITY_TYPES)[number];

export type MembershipRole = 'OWNER' | 'ADMIN' | 'MEMBER' | 'BILLING';

export type ApiErrorEnvelope = {
  statusCode: number;
  message: string | string[];
  error?: string;
  path?: string;
  timestamp?: string;
};

export type AuthSessionUser = {
  id: string;
  email: string;
  name: string | null;
};

export type AuthSessionResponse = {
  user: AuthSessionUser;
  /** Present only when the client opts in via X-RateGuard-Token-Response: bearer. */
  accessToken?: string;
  tokenType?: 'Bearer';
};

/** Enumeration-safe register acknowledgement (never includes a session). */
export type AuthRegisterResponse = {
  message: string;
};

/** @deprecated Prefer AuthSessionResponse — kept for transitional clients. */
export type AuthTokenResponse = {
  accessToken: string;
  tokenType: 'Bearer';
  user: {
    id: string;
    email: string;
    name?: string | null;
  };
};

export type UserProfile = {
  id: string;
  email: string;
  name: string | null;
  emailVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type OrganizationDto = {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
  role?: MembershipRole;
};

export type MembershipDto = {
  id: string;
  userId: string;
  organizationId: string;
  role: MembershipRole;
  email: string;
  name: string | null;
  createdAt: string;
};

/** Roles that may be assigned via invites / role-change APIs. */
export type AssignableMembershipRole = 'ADMIN' | 'MEMBER';

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED';

export type OrganizationInvitationDto = {
  id: string;
  organizationId: string;
  email: string;
  role: AssignableMembershipRole;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
  invitedBy: {
    id: string;
    email: string;
    name: string | null;
  };
  /** True when expiresAt is in the past while status is still PENDING. */
  expired: boolean;
};

export type EmailDeliveryStatus =
  | 'sent'
  | 'failed'
  | 'not_configured'
  | 'skipped';

export type EmailDeliveryResultDto = {
  status: EmailDeliveryStatus;
  code?: string;
};

export type OrganizationEmailStatusDto = {
  configured: boolean;
  status: 'ready' | 'not_configured';
};

/** Returned only from invitation create/resend — includes one-time raw token + link. */
export type OrganizationInvitationCreatedDto = OrganizationInvitationDto & {
  token: string;
  inviteUrl: string;
  emailDelivery: EmailDeliveryResultDto;
};

export type InvitationPreviewDto = {
  organizationId: string;
  organizationName: string;
  email: string;
  role: AssignableMembershipRole;
  expiresAt: string;
  expired: boolean;
};

export type AuditLogDto = {
  id: string;
  organizationId: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: {
    id: string;
    email: string;
    name: string | null;
  } | null;
};

export type PaginatedAuditLogsDto = {
  page: number;
  pageSize: number;
  total: number;
  items: AuditLogDto[];
};

export type ProjectDto = {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
};

export type PolicyStatus = 'ACTIVE' | 'INACTIVE';

export type RateLimitExtraWindow = {
  name?: string;
  limit: number;
  windowSeconds: number;
};

export type RateLimitPolicyDto = {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  shortLimit: number;
  shortWindowSeconds: number;
  longLimit: number;
  longWindowSeconds: number;
  /** Phase 7 optional fields (absent until advanced migration is applied). */
  extraWindows?: RateLimitExtraWindow[] | null;
  burstLimit?: number | null;
  burstWindowSeconds?: number | null;
  quotaLimit?: number | null;
  quotaPeriodSeconds?: number | null;
  status: PolicyStatus;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
};

export type RateLimitRuleScope = 'API_KEY' | 'CLIENT_IP' | 'USER' | 'ENDPOINT';

export type RateLimitRuleDto = {
  id: string;
  projectId: string;
  policyId: string | null;
  name: string;
  priority: number;
  scope: RateLimitRuleScope;
  matchMethod: string | null;
  matchPathPrefix: string | null;
  limit: number;
  windowSeconds: number;
  status: PolicyStatus;
  createdAt: string;
  updatedAt: string;
};

export type EffectiveLimitSource =
  | 'api_key_policy'
  | 'project_default'
  | 'legacy';

/** Policy Studio dry-run request (no Redis / no persistence). */
export type PolicySimulateRequest = {
  policyId?: string;
  policy?: {
    name: string;
    description?: string | null;
    status?: PolicyStatus;
    shortLimit: number;
    shortWindowSeconds: number;
    longLimit: number;
    longWindowSeconds: number;
    extraWindows?: RateLimitExtraWindow[] | null;
    burstLimit?: number | null;
    burstWindowSeconds?: number | null;
    quotaLimit?: number | null;
    quotaPeriodSeconds?: number | null;
  };
  rules?: Array<{
    id?: string;
    name: string;
    priority?: number;
    scope: RateLimitRuleScope;
    matchMethod?: string | null;
    matchPathPrefix?: string | null;
    limit: number;
    windowSeconds: number;
    status?: PolicyStatus;
  }>;
  sample: {
    method?: string | null;
    path?: string | null;
    clientIp?: string | null;
    apiKeyId?: string | null;
    userId?: string | null;
  };
};

export type PolicySimulateResult = {
  simulation: true;
  redisTouched: false;
  persisted: false;
  policyEnabled: boolean;
  summary: {
    name: string;
    description: string | null;
    who: string[];
    short: { limit: number; windowSeconds: number };
    long: { limit: number; windowSeconds: number };
    extras: Array<{ name?: string; limit: number; windowSeconds: number }>;
    burst: { limit: number; windowSeconds: number } | null;
    quota: { limit: number; windowSeconds: number } | null;
    matchedRuleCount: number;
    skippedRuleCount: number;
  };
  windows: Array<{
    id: string;
    limit: number;
    windowSeconds: number;
    subjectKey: string;
    source: 'short' | 'long' | 'extra' | 'burst' | 'quota' | 'rule';
    ruleName?: string;
    ruleScope?: string;
  }>;
  matchedRules: Array<{
    id: string;
    name: string;
    scope: string;
    limit: number;
    windowSeconds: number;
  }>;
  skippedRules: Array<{
    id: string;
    name: string;
    scope: string;
    reason: string;
  }>;
};

export type ApiKeyPublic = {
  id: string;
  userId: string;
  projectId: string;
  policyId: string | null;
  name: string;
  keyPrefix: string;
  status: 'ACTIVE' | 'REVOKED';
  requestsPerMinute: number;
  requestsPerDay: number;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ApiKeyCreated = ApiKeyPublic & {
  rawKey: string;
};

export type ForgotPasswordResponse = {
  message: string;
  /** Development-only reset token; never present in production. */
  resetToken?: string;
};

export type UpstreamStatus = 'ACTIVE' | 'INACTIVE';

export type UpstreamAuthMethod = 'NONE' | 'BEARER';

export type UpstreamHealthStatus = 'UNKNOWN' | 'HEALTHY' | 'UNHEALTHY';

export type UpstreamDto = {
  id: string;
  projectId: string;
  name: string;
  slug: string;
  baseUrl: string;
  status: UpstreamStatus;
  connectTimeoutMs: number;
  /** Configured upstream auth method. Secrets are never returned. */
  authMethod: UpstreamAuthMethod;
  /** True when an encrypted upstream credential is stored. */
  authConfigured: boolean;
  /** Last-4 hint only; never the full secret or ciphertext. */
  authSecretHint: string | null;
  healthStatus: UpstreamHealthStatus;
  lastHealthCheckAt: string | null;
  lastHealthSuccessAt: string | null;
  lastHealthFailureAt: string | null;
  lastHealthLatencyMs: number | null;
  lastHealthStatusCode: number | null;
  /** Safe failure reason; never includes secrets. */
  lastHealthError: string | null;
  /** Non-secret configuration notes only. */
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
};

export type GatewayEventCategory =
  | 'SUCCESS'
  | 'CLIENT_AUTH'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'GATEWAY_ERROR';

export type AnalyticsOverview = {
  range: { from: string; to: string };
  totals: {
    requests: number;
    successful: number;
    failed: number;
    rateLimited: number;
    upstreamErrors: number;
    clientAuthErrors: number;
    gatewayErrors: number;
    averageLatencyMs: number | null;
  };
};

export type AnalyticsTimeseriesPoint = {
  timestamp: string;
  total: number;
  successful: number;
  failed: number;
  rateLimited: number;
};

/** Latency summary for a project/date range (milliseconds). */
export type AnalyticsLatencySummary = {
  range: { from: string; to: string };
  samples: number;
  averageMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  p99Ms: number | null;
  minMs: number | null;
  maxMs: number | null;
};

/** Time-bucketed latency statistics (milliseconds). */
export type AnalyticsLatencyTrendPoint = {
  timestamp: string;
  samples: number;
  averageMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  p99Ms: number | null;
};

export type AnalyticsLatencyTrend = {
  range: { from: string; to: string };
  bucketHours: number;
  points: AnalyticsLatencyTrendPoint[];
};

/** Server-side endpoint aggregation row (path + method). */
export type AnalyticsEndpointAggregate = {
  method: string;
  path: string;
  total: number;
  successful: number;
  failed: number;
  rateLimited: number;
  averageLatencyMs: number | null;
  p95LatencyMs: number | null;
};

export type AnalyticsEndpointSort = 'requests' | 'failures' | 'p95';

export type AnalyticsEndpointsPage = {
  range: { from: string; to: string };
  page: number;
  pageSize: number;
  total: number;
  items: AnalyticsEndpointAggregate[];
  mostRequestedEndpoint: AnalyticsEndpointAggregate | null;
};

export type AnalyticsActivityItem = {
  id: string;
  method: string;
  path: string;
  statusCode: number;
  category: GatewayEventCategory;
  latencyMs: number | null;
  rateLimited: boolean;
  upstreamSlug: string | null;
  createdAt: string;
  apiKey: { id: string; name: string; keyPrefix: string } | null;
  upstream: { id: string; name: string; slug: string } | null;
};

/** Flat, non-secret row used by analytics CSV/JSON exports. */
export type AnalyticsExportRow = {
  createdAt: string;
  category: string;
  method: string;
  path: string;
  statusCode: number;
  latencyMs: number | null;
  rateLimited: boolean;
  apiKeyName: string | null;
  apiKeyPrefix: string | null;
  upstreamName: string | null;
  upstreamSlug: string | null;
};

export type WebhookEventCategory =
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'GATEWAY_ERROR';

export type ProjectWebhookDto = {
  id: string;
  projectId: string;
  url: string;
  enabled: boolean;
  eventCategories: WebhookEventCategory[];
  signingSecretHint: string;
  createdAt: string;
  updatedAt: string;
};

/** Returned only from create/upsert (first time) or rotate-secret. */
export type ProjectWebhookSecretDto = ProjectWebhookDto & {
  signingSecret: string;
};

export type WebhookDeliveryStatus = 'PENDING' | 'DELIVERED' | 'FAILED';

export type WebhookRetryOutcome =
  | 'NONE'
  | 'SCHEDULED'
  | 'EXHAUSTED'
  | 'NOT_RETRYABLE';

/** Delivery attempt visible to operators. Never includes signing secrets. */
export type WebhookDeliveryAttemptDto = {
  id: string;
  webhookId: string;
  projectId: string;
  eventId: string;
  category: string;
  attemptNumber: number;
  status: WebhookDeliveryStatus;
  httpStatus: number | null;
  failureReason: string | null;
  durationMs: number | null;
  retryOutcome: WebhookRetryOutcome;
  createdAt: string;
};

/** One enforced rate-limit / quota window snapshot from Redis peek. */
export type RateLimitWindowUsage = {
  id: string;
  limit: number;
  used: number;
  remaining: number;
  windowSeconds: number;
  resetSeconds: number;
};

/** Enriched GET /v1/api-keys/:id/usage response (backward compatible). */
export type ApiKeyUsageDto = {
  apiKeyId: string;
  status: string;
  keyPrefix?: string;
  lastUsedAt: string | Date | null;
  advancedSchemaReady: boolean;
  redisAvailable: boolean;
  policy: {
    id: string | null;
    source: string;
    shortWindowSeconds: number;
    longWindowSeconds: number;
    burstLimit?: number | null;
    burstWindowSeconds?: number | null;
    quotaLimit?: number | null;
    quotaPeriodSeconds?: number | null;
  };
  limits: {
    requestsPerMinute: number;
    requestsPerDay: number;
    shortLimit: number;
    longLimit: number;
  };
  current: {
    minuteUsed: number;
    minuteRemaining: number;
    dayUsed: number;
    dayRemaining: number;
  };
  windows: RateLimitWindowUsage[];
};

export type AnalyticsExportJson = {
  meta: {
    organizationId: string;
    projectId: string;
    exportedAt: string;
    range: { from: string; to: string };
    format: 'json';
    maxRows: number;
    totalMatching: number;
    returned: number;
    truncated: boolean;
  };
  summary: AnalyticsOverview['totals'];
  items: AnalyticsExportRow[];
};
