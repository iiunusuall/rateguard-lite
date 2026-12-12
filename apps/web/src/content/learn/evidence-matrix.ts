/**
 * D0 evidence matrix — verified endpoints, UI fields, docs, and limitations.
 * Source: Nest controllers, web forms, docs/*.md, packages/shared.
 * Do not invent rows; mark gaps explicitly.
 */

export type EvidenceRow = {
  id: string;
  capability: string;
  api: string[];
  uiRoutes: string[];
  docs: string[];
  status: 'implemented' | 'limited' | 'missing';
  notes: string;
};

export const EVIDENCE_LIMITATIONS: string[] = [
  'One webhook config per project; events RATE_LIMITED | UPSTREAM_ERROR | GATEWAY_ERROR; ≤2 delivery attempts',
  'No organization or project DELETE APIs; no ownership transfer; BILLING role not assignable',
  'Rate-limit rules: create/list/delete only (no PATCH update)',
  'docker-compose.yml: postgres, redis, optional api — no web service',
  'USER rule scope uses API key owner userId, not upstream end-user identity',
  'User.emailVerifiedAt exists in Prisma; no email-verification endpoints',
  'Quota Center live counters are Redis fixed-window snapshots; historical panels are rejection rates, not quota-fill %',
  'No billing, SSO/OAuth, multi-region, sliding-window/token-bucket limits, or in-app alert-rules product',
  'Backup/restore via npm scripts only (db:backup / db:restore) — no REST backup API',
  'Alerts & notifications = outbound webhooks + optional SMTP for invites/password reset only',
];

export const EVIDENCE_MISSING: string[] = [
  'Separate in-app Alerts product beyond webhooks/SMTP — not implemented',
  'emailVerifiedAt verification flow — not implemented',
  'Org/project hard-delete — not implemented',
  'Rate-limit rule PATCH — not implemented',
  'Compose web service — not implemented (run Next.js on host)',
];

export const EVIDENCE_MATRIX: EvidenceRow[] = [
  {
    id: 'auth',
    capability: 'Session auth (register/login/logout/me/password reset)',
    api: [
      'POST /v1/auth/register',
      'POST /v1/auth/login',
      'POST /v1/auth/logout',
      'GET /v1/auth/me',
      'POST /v1/auth/forgot-password',
      'POST /v1/auth/reset-password',
      'GET|PATCH /v1/me',
    ],
    uiRoutes: [
      '/login',
      '/register',
      '/forgot-password',
      '/reset-password',
      '/settings/profile',
    ],
    docs: ['README.md', 'docs/security.md'],
    status: 'implemented',
    notes: 'Cookie rg_session; optional Bearer via X-RateGuard-Token-Response: bearer',
  },
  {
    id: 'orgs',
    capability: 'Organizations & projects',
    api: [
      'POST|GET /v1/organizations',
      'GET|PATCH /v1/organizations/:orgId',
      'POST|GET|PATCH /v1/organizations/:orgId/projects[/:projectId]',
    ],
    uiRoutes: ['/organizations', '/organizations/[orgId]', '…/projects/[projectId]'],
    docs: ['docs/organizations.md'],
    status: 'implemented',
    notes: 'No DELETE for org or project',
  },
  {
    id: 'members',
    capability: 'Members & invitations',
    api: [
      'GET|POST|PATCH|DELETE …/members',
      'POST|GET …/invitations',
      'POST …/invitations/:id/resend|revoke',
      'GET /v1/invitations/preview',
      'POST /v1/invitations/accept',
      'GET …/email-status',
    ],
    uiRoutes: ['…/members', '/invitations/accept'],
    docs: ['docs/organizations.md', 'docs/invitations-email.md'],
    status: 'implemented',
    notes: 'Assignable roles ADMIN|MEMBER only; SMTP optional',
  },
  {
    id: 'api-keys',
    capability: 'API keys lifecycle',
    api: [
      'POST|GET|PATCH …/api-keys',
      'POST …/api-keys/:id/revoke|rotate',
      'Legacy POST|GET|PATCH /v1/api-keys…',
      'GET /v1/api-keys/:id/usage',
    ],
    uiRoutes: ['…/projects/[projectId]'],
    docs: ['docs/api-keys.md'],
    status: 'implemented',
    notes: 'Raw key shown once; hashed at rest',
  },
  {
    id: 'policies',
    capability: 'Policies, rules, simulate',
    api: [
      'POST|GET|PATCH|DELETE …/policies',
      'POST …/policies/simulate',
      'POST …/activate|deactivate|set-default',
      'POST|GET|DELETE …/rate-limit-rules',
    ],
    uiRoutes: ['…/policies'],
    docs: ['docs/rate-limits.md'],
    status: 'limited',
    notes: 'Rules have no PATCH; fixed-window only',
  },
  {
    id: 'upstreams',
    capability: 'Upstream targets',
    api: [
      'POST|GET|PATCH|DELETE …/upstreams',
      'POST …/health-check|activate|deactivate',
    ],
    uiRoutes: ['…/upstreams'],
    docs: ['docs/gateway.md'],
    status: 'implemented',
    notes: 'Auth NONE|BEARER; on-demand health-check',
  },
  {
    id: 'gateway',
    capability: 'Gateway proxy',
    api: [
      'ALL /v1/gateway/:upstreamSlug',
      'ALL /v1/gateway/:upstreamSlug/*path',
      'GET /v1/protected/ping',
    ],
    uiRoutes: ['/learn/api/gateway', 'dashboard getting-started curl'],
    docs: ['docs/gateway.md', 'docs/architecture.md'],
    status: 'implemented',
    notes: 'X-API-Key; SSRF DNS pin; Redis fail-closed → 503',
  },
  {
    id: 'webhooks',
    capability: 'Project webhooks (notifications)',
    api: [
      'GET|PUT|PATCH|DELETE …/webhooks',
      'GET …/webhooks/deliveries',
      'POST …/rotate-secret|test',
    ],
    uiRoutes: ['…/webhooks'],
    docs: ['docs/webhooks.md'],
    status: 'limited',
    notes: 'One per project; three event types; HMAC signing',
  },
  {
    id: 'analytics',
    capability: 'Analytics & export',
    api: [
      'GET …/analytics/overview|timeseries|status-codes|errors|top-keys|top-upstreams|utilization|activity|latency|latency-trend|endpoints|export',
      'GET …/usage/overview',
    ],
    uiRoutes: ['/monitoring/*'],
    docs: ['docs/monitoring.md', 'docs/analytics-export.md'],
    status: 'implemented',
    notes: 'OWNER/ADMIN; retention ANALYTICS_RETENTION_DAYS',
  },
  {
    id: 'quota',
    capability: 'Rate Limit & Quota Center',
    api: ['Usage + analytics errors/utilization (via UI APIs)'],
    uiRoutes: ['/monitoring/quota', '/monitoring/quota/keys/[apiKeyId]'],
    docs: ['docs/rate-limits.md', 'README known limitations'],
    status: 'limited',
    notes: 'Live Redis snapshots ≠ historical quota fill',
  },
  {
    id: 'audit',
    capability: 'Organization audit logs',
    api: ['GET /v1/organizations/:orgId/audit-logs'],
    uiRoutes: ['…/audit'],
    docs: ['docs/organizations.md', 'packages/shared ORG_AUDIT_ACTIONS'],
    status: 'implemented',
    notes: '35 org audit actions; excludes login/register/password-reset',
  },
  {
    id: 'health-ops',
    capability: 'Health Center & ops status',
    api: ['GET /v1/health', 'GET /v1/ops/status'],
    uiRoutes: ['/monitoring/health', 'dashboard health strip'],
    docs: ['docs/database.md', 'docs/installation.md'],
    status: 'implemented',
    notes: 'Backup guidance points to scripts; ops JWT any user',
  },
  {
    id: 'self-host',
    capability: 'Install, compose, migrations, backup',
    api: [],
    uiRoutes: ['/learn/configure/*', '/monitoring/health'],
    docs: [
      'docs/installation.md',
      'docs/docker.md',
      'docs/environment.md',
      'docs/database.md',
      'docs/production-migrations.md',
      'docs/troubleshooting.md',
    ],
    status: 'implemented',
    notes: 'Operator runbooks; not in-app mutate',
  },
  {
    id: 'alerts-product',
    capability: 'Dedicated alert rules / notification center',
    api: [],
    uiRoutes: [],
    docs: [],
    status: 'missing',
    notes: 'Document under webhooks + SMTP only',
  },
];
