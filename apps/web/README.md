# `@rateguard/web`

Next.js App Router dashboard for RateGuard Lite.

This workspace is the operator UI: authentication screens, organizations, projects, API keys, policies, upstreams, monitoring/analytics (including CSV/JSON export), members/invitations, and audit views. It talks to `@rateguard/api` over HTTP with cookie-based sessions.

For overall product setup, use the **repository root** [README](../../README.md) and [docs/](../../docs/).

## Develop

From the monorepo root (preferred):

```bash
npm run dev:web
```

Or inside this workspace:

```bash
npm run dev
```

Default URL: **http://localhost:3001** (API expected on **http://localhost:3000**).

## Environment

Create `apps/web/.env.local` when you need overrides:

```bash
# Local dashboard → Nest on the host (development)
NEXT_PUBLIC_API_URL=http://localhost:3000

# Self-hosted production — pick one topology:
# 1) Same public origin (recommended): leave NEXT_PUBLIC_API_URL unset; TLS reverse
#    proxy serves this UI and routes /v1/* to Nest.
# 2) Split hosts: set NEXT_PUBLIC_API_URL to the public API origin and allowlist
#    the web origin on the API (CORS_ORIGIN / WEB_APP_URL).
# NEXT_PUBLIC_API_URL=https://api.example.com

# Optional Next.js rewrite target for /v1/* (absolute https origin only). Useful
# when the web process must proxy to a separate API; not required when your edge
# proxy already routes /v1 to Nest.
# RATEGUARD_API_PROXY_ORIGIN=https://api.example.com

# Public API host for Gateway curl examples (X-API-Key). Not used for cookie sessions.
# NEXT_PUBLIC_GATEWAY_API_URL=https://api.example.com
```

Do not put SMTP passwords or JWT secrets in the web env — those belong to the API operator environment only.

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev -w @rateguard/web` | Development server |
| `npm run build -w @rateguard/web` | Production build |
| `npm run start -w @rateguard/web` | Start production server |
| `npm run test -w @rateguard/web` | Vitest unit tests |

Stop the dev server before running a production build against this app’s `.next` directory.

## Application structure (high level)

```text
src/app/(app)/…          Authenticated App Router pages
src/app/(auth)/…         Login / register / password flows
src/features/…           Domain API clients (orgs, analytics, …)
src/i18n/                English + Persian dictionaries & provider
src/components/ui/       Shared UI primitives
src/lib/api.ts           Fetch helper + ApiError
```

### Notable routes

| Route | Purpose |
|-------|---------|
| `/dashboard` | Home |
| `/organizations/[orgId]` | Organization overview |
| `/organizations/[orgId]/members` | Members & invitations |
| `/organizations/[orgId]/audit` | Audit log |
| `/organizations/[orgId]/projects/[projectId]` | Project |
| `…/policies` | Rate-limit policies |
| `…/upstreams` | Upstream APIs |
| `…/monitoring` | Analytics + export |
| `/invitations/accept` | Accept invite |
| `/monitoring` | Project picker for analytics |

## i18n

UI copy lives in `src/i18n/messages/en.ts` and `fa.ts`. Persian uses RTL layout; isolate LTR for technical strings (emails, URLs, tokens).
