# Architecture overview

## Monorepo layout

```text
apps/api          NestJS HTTP API + gateway + Prisma
apps/web          Next.js dashboard
packages/shared   Shared DTO / type contracts
```

## Runtime components

| Component | Responsibility |
|-----------|----------------|
| PostgreSQL | Users, orgs, memberships, keys (hashed), policies, upstreams, invitations (hashed), audit, gateway events |
| Redis | Atomic fixed-window rate-limit counters (Lua); dual-window by default, multi-window/burst/quota/rules when Phase 7 migration is applied |
| Nest API | Auth, RBAC, CRUD, gateway proxy, analytics, mail (optional) |
| Next.js web | Operator UI; talks to API with cookie session |

## Gateway path

1. Client calls `/v1/gateway/{slug}/…` with `X-API-Key`.
2. API validates the key and resolves the owning project.
3. Rate-limit policy is enforced in Redis.
4. Upstream row is loaded (must be `ACTIVE` and project-scoped).
5. Request is forwarded with SSRF checks and hop-by-hop header stripping.
6. A `GatewayRequestEvent` may be recorded best-effort for analytics.

## Tenancy

Almost all management APIs are nested under `/v1/organizations/:orgId/…`. Guards require a JWT and organization membership. Project resources are further scoped by `projectId` belonging to that organization.
