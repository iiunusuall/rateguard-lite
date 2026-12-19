# RateGuard Lite

**Self-hosted API gateway control plane** for teams that need API keys, advanced rate limiting, upstream proxying, and operational analytics — without a hosted SaaS bill.

![RateGuard Lite product showcase](docs/screenshots/product-showcase.png)

<p align="center">
  <em>API gateway · Policy Studio · API keys · Analytics · Rate limits &amp; quotas · Upstreams · Organizations / RBAC · Webhooks · Audit logs</em>
</p>

[![CI](https://github.com/iiunusuall/rateguard-lite/actions/workflows/ci.yml/badge.svg)](https://github.com/iiunusuall/rateguard-lite/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

> Designed for **self-hosted** deployments. This repository does not claim a public hosted RateGuard Lite cloud product.

## Product overview

RateGuard Lite sits in front of your APIs. Clients send requests with an API key; the gateway validates the key, enforces Redis-backed rate-limit policy, and proxies traffic to your upstream services. Operators manage organizations, projects, keys, policies, upstreams, webhooks, and analytics from an Ink & Signal dashboard with Light / Dark / System themes and English (LTR) + Persian (RTL).

### How a request flows

```text
Client
  │  X-API-Key: rg_live_…
  ▼
RateGuard Gateway  (/v1/gateway/{upstreamSlug}/…)
  │  1. Validate API key (missing / invalid / revoked / expired)
  │  2. Enforce Redis fixed-window rate limits (all applicable windows)
  │  3. Resolve ACTIVE upstream by slug (project-scoped)
  │  4. Forward method, path, query, body (sanitized headers)
  ▼
Your upstream API
  │
  ▼
Response (+ rate-limit headers + best-effort analytics event)
```

## Feature screenshots

Individual captures from the running app for reviewers who want to inspect each surface in detail.

### Advanced Policy Studio

![Policy Studio](docs/screenshots/policy-studio.png)

<p align="center"><em>Policy Studio — short/long windows, burst protection, quotas, extra windows, granular rules, and simulation.</em></p>

### API key management

![API keys](docs/screenshots/api-keys.png)

<p align="center"><em>Project API keys — create, revoke, and rotate keys. Raw secrets are shown once and hashed at rest.</em></p>

### Dashboard & platform health

![Dashboard](docs/screenshots/dashboard.png)

<p align="center"><em>Command-center dashboard — KPI cards, densified traffic timeseries, platform health, and recent activity.</em></p>

### Monitoring & analytics

![Traffic analytics](docs/screenshots/analytics.png)

<p align="center"><em>Traffic Overview — request volume, success/failure mix, exports, and recent gateway activity.</em></p>

### Rate Limit & Quota Center

![Rate Limit & Quota Center](docs/screenshots/quota-center.png)

<p align="center"><em>Rate Limits &amp; Quotas — live Redis usage snapshots per API key, plus historical rate-limit rejection trends (not quota fill).</em></p>

### Upstream management

![Upstreams](docs/screenshots/upstreams.png)

<p align="center"><em>Upstream destinations — slug-scoped HTTPS targets for the RateGuard gateway proxy.</em></p>

### Organizations & RBAC

![Organizations](docs/screenshots/organizations.png)

<p align="center"><em>Organization members and roles — OWNER / ADMIN / MEMBER.</em></p>

### Webhooks

![Webhooks](docs/screenshots/webhooks.png)

<p align="center"><em>HTTPS webhook endpoints with HMAC signing for operational events.</em></p>

### Audit logs

![Audit logs](docs/screenshots/audit-logs.png)

<p align="center"><em>Organization membership and invitation audit trail.</em></p>

## Complete feature list

- **API gateway & upstream proxying** — SSRF-aware proxy with DNS IP pinning and sanitized headers
- **API key lifecycle** — create, revoke, rotate; hashed at rest; raw key shown once
- **Advanced rate limiting** — multi-window limits, burst protection, long-term quotas
- **Granular rate-limit rules** — API key / user / client IP / endpoint targeting with IETF-style response headers
- **Policy Studio & simulation** — design and simulate policies in the dashboard
- **Command-center dashboard** — KPIs, multi-series traffic chart, error trend, recent activity
- **Traffic & performance analytics** — volume, latency, utilization views from recorded events
- **Endpoint & error analytics** — status-code distribution and category breakdowns
- **API key & upstream analytics** — top keys and upstreams by recorded volume
- **Rate Limit & Quota Center** — live Redis window/quota snapshots for project API keys, per-key usage detail, and historical gateway rejection trends (rejection rate ≠ quota fill)
- **Organizations, projects & RBAC** — OWNER / ADMIN / MEMBER roles
- **Webhooks** — HTTPS endpoints with HMAC signing and retries for rate-limit / upstream / gateway errors
- **Audit logs** — organization membership and invitation audit trail
- **Platform health** — PostgreSQL and Redis health indicators
- **Localization** — English and Persian
- **RTL / LTR layouts** — direction-aware shell and forms
- **Themes** — Light, Dark, and System with persistence
- **Analytics export** — sanitized CSV/JSON downloads (bounded)
- **Invitations** — secure invite links plus Gmail/mailto/Web Share/copy-link sharing; optional SMTP
- **CI** — GitHub Actions with Postgres 16 + Redis 7

### Known limitations

- Latency percentiles and endpoint aggregates require recorded `GatewayRequestEvent.latencyMs` / path+method data; empty ranges correctly return null latency metrics and empty endpoint lists.
- Quota Center live counters are Redis snapshots for the current fixed window only — not historical quota-fill charts. Historical panels show gateway rate-limit **rejection** rates from recorded events, which are not remaining-quota percentages.
- Billing and hosted SaaS are out of scope.

See [docs/rate-limits.md](docs/rate-limits.md) and [docs/monitoring.md](docs/monitoring.md).

## Technology stack

| Layer | Choice |
|------|--------|
| API | NestJS 12, Prisma 7, Redis Lua rate limiting |
| Web | Next.js 15 App Router, Tailwind CSS v4 |
| Shared | TypeScript DTOs (`packages/shared`) |
| Data | PostgreSQL 16, Redis 7 |
| Runtime | Node.js ≥ 26.13, npm workspaces |

## Architecture

| Path | Role |
|------|------|
| `apps/api` | NestJS API, Prisma, Redis rate limiting, gateway |
| `apps/web` | Operator dashboard (themes, i18n, analytics) |
| `packages/shared` | Shared TypeScript DTOs |

## Requirements

- Node.js **≥ 26.13.0**
- Docker (for PostgreSQL + Redis; optional API container)
- npm 10+

## Quick start

### 1. Environment

```bash
cp .env.example .env
```

**PowerShell:**

```powershell
Copy-Item .env.example .env
```

Edit `.env`: set **`POSTGRES_PASSWORD`** and **`REDIS_PASSWORD`** (required by Compose — no weak defaults), `JWT_SECRET` (≥ 32 chars), and confirm `CORS_ORIGIN=http://localhost:3001`. Align `DATABASE_URL` credentials with `POSTGRES_*` and put the Redis password in `REDIS_URL`.

### 2. Infrastructure

```bash
docker compose up -d postgres redis
```

Compose also defines an optional `api` service. The web UI is **not** part of Compose — run it on the host (see below).

### 3. Install & migrate

```bash
npm install
npm run prisma:generate
npm run prisma:deploy
```

On a **fresh database**, `prisma:deploy` applies **all** shipped migrations in order (including Phase 7 advanced rate limiting). See [Database migrations](#database-migrations) below.

### 4. Run API + web

```bash
npm run dev:api
npm run dev:web
```

- API: `http://localhost:3000` (Swagger in non-production: `/docs`)
- Web: `http://localhost:3001`

Register the first account in the UI. Registration creates a personal organization and default project.

## Environment configuration

See [docs/environment.md](docs/environment.md), [docs/quickstart.md](docs/quickstart.md), and root [`.env.example`](.env.example).

Critical variables:

| Variable | Purpose |
|----------|---------|
| `POSTGRES_PASSWORD` | Required for Compose Postgres (no default) |
| `REDIS_PASSWORD` | Required for Compose Redis AUTH (no default) |
| `DATABASE_URL` | PostgreSQL (host-run API → `localhost`) |
| `REDIS_URL` | Redis; include the password when Compose AUTH is enabled |
| `JWT_SECRET` | Session signing secret |
| `CORS_ORIGIN` / `WEB_APP_URL` | Browser origin / invite & reset links |
| `ENCRYPTION_KEY` | Encrypts webhook signing secrets and Upstream Bearer tokens. Optional until you store either. Must be 32-byte base64 or 64-char hex; a bad value fails startup. |
| `TRUST_PROXY` | Opt-in reverse-proxy trust for `req.ip` (CLIENT_IP rules + auth throttle). Requires `TRUSTED_PROXIES`. |
| `TRUSTED_PROXIES` | Comma-separated **edge proxy** IPs/CIDRs (or `loopback` / `linklocal` / `uniquelocal`) when `TRUST_PROXY=true`. IPv4 CIDRs must be `/8` or longer; IPv6 `/16` or longer. `/0`, `*`, covering `/1` pairs, and other “trust all clients” allowlists are rejected. Prefer a single private edge CIDR (e.g. `10.0.0.0/8`) — never list arbitrary public client ranges. |
| `SMTP_*` | Optional invitation + production password-reset email |

Never commit real secrets. Do not derive invitation URLs from request `Host` headers — use `WEB_APP_URL`.

## Database migrations

Migrations live under `apps/api/prisma/migrations/` (init through tip `20261211100000_pending_invitation_normalized_email`, including upstream auth/health and webhook delivery history).

```bash
npm run prisma:generate
npm run prisma:deploy
```

| Situation | Guidance |
|-----------|----------|
| **Fresh install / empty database** | Run `npm run prisma:deploy`. This applies every migration shipped in the repository, including Phase 7 advanced rate limiting (`20260322070000_advanced_rate_limiting`). |
| **Existing production / shared database** | Backup first, review pending migration SQL, then run `prisma:deploy` in a controlled maintenance window. See [docs/database.md](docs/database.md). |

Cloning the repository does **not** change any database. Migration files (including Phase 7) are shipped in-tree; applying them is an explicit operator step (`prisma:deploy`). Until Phase 7 is applied on a given database, dual-window / legacy enforcement continues and advanced schema features stay unavailable.

Do not reset databases that hold live data. The API container does **not** migrate on start by default (`PRISMA_MIGRATE_ON_START=false`). Docker networking: [docs/docker.md](docs/docker.md).

## Backup, restore, and health

Host CLI only (the dashboard does not restore databases):

```bash
npm run db:backup
npm run db:restore -- --file backups/rateguard-YYYYMMDDTHHMMSSZ.dump --dry-run
npm run db:restore -- --file backups/rateguard-YYYYMMDDTHHMMSSZ.dump --confirm YOUR_DB
```

Dumps are written under `backups/`. Restore is destructive when `--replace-objects` is used. Details: [docs/database.md](docs/database.md).

- Readiness: `GET /v1/health/ready` (`200` only when Postgres and Redis respond)
- Summary: `GET /v1/health` (may be HTTP `200` with `"status":"degraded"`)

## Continuous integration

GitHub Actions (`.github/workflows/ci.yml`) runs on pull requests and pushes to `main`: `npm ci`, shared build, Prisma generate, API unit tests, API e2e with Postgres 16 + Redis 7, web Vitest, API build, and web build.

## Development

```bash
npm run dev:api      # Nest watch mode
npm run dev:web      # Next.js on :3001
npm run build        # shared + api + web
npm test             # API unit tests
npm run test:e2e     # API e2e (needs Postgres + Redis + migrations)
npm run test -w @rateguard/web
```

**Tip:** stop any Next.js process on port 3001 before `npm run build:web` — never run `next dev` and `next build` against the same `.next` directory concurrently.

## API keys

1. Sign in to the dashboard (or call `POST /v1/auth/register`).
2. Open a project → create an API key.
3. Copy the **raw key once** (`rg_live_…`). Only a hash is stored.
4. Call the gateway:

```http
GET /v1/gateway/{upstreamSlug}/your/path
X-API-Key: rg_live_…
```

Details: [docs/api-keys.md](docs/api-keys.md), [docs/gateway.md](docs/gateway.md).

## Upstreams & rate limits

- Create an upstream with an HTTPS `baseUrl` and slug (private/loopback URLs blocked unless explicitly allowed for local tests).
- Attach or inherit a rate-limit policy (short/long windows in the dashboard; advanced fields via API).
- Denied requests do not increment Redis counters.
- Successful and rejected limited requests return rate-limit headers (`RateLimit-*`, legacy `X-RateLimit-*`, and `Retry-After` on 429).

See [docs/rate-limits.md](docs/rate-limits.md).

## Monitoring & export

Project **Monitoring** shows overview, timeseries, status codes, errors, top keys/upstreams, utilization, and recent activity for `24h` / `7d` / `30d`.

**Rate Limits & Quotas** (`/monitoring/quota`) shows live Redis usage for keys in the selected project and a separate historical rejection panel from gateway events. Per-key detail is available under `/monitoring/quota/keys/[apiKeyId]` and from project API key management. See [docs/monitoring.md](docs/monitoring.md#rate-limit--quota-center).

**Export** downloads sanitized events:

```http
GET /v1/organizations/{orgId}/projects/{projectId}/analytics/export?format=csv&range=24h
Authorization: Bearer <session>
```

- Formats: `csv`, `json`
- Cap: **5000** rows per download (`X-Export-Truncated` when truncated)
- No raw keys, tokens, bodies, or credentials

See [docs/monitoring.md](docs/monitoring.md) and [docs/analytics-export.md](docs/analytics-export.md).

## Organizations, invitations & email

- Owners/admins invite members; tokens are hashed; links expire.
- Share via **Gmail compose**, **mailto**, **Web Share**, or **copy-link** without SMTP.
- Optional SMTP (`SMTP_HOST`, `SMTP_FROM`, …) enables automatic server-side delivery.
- Opening Gmail/mailto does **not** mean the email was sent.

See [docs/organizations.md](docs/organizations.md) and [docs/invitations-email.md](docs/invitations-email.md).

## English & Persian

The web app supports `en` (LTR) and `fa` (RTL) with a language switcher. Technical values (emails, URLs, tokens) use LTR isolation where needed.

## Security notes

- JWT sessions (HttpOnly cookie for the browser client)
- API keys hashed; never re-exported
- Invitation tokens hashed; raw token only in create/resend responses
- Gateway SSRF protections, header filtering, and DNS IP pinning
- CSV export formula-injection escaping
- SMTP credentials are operator-managed env secrets — never returned by the API

More: [docs/security.md](docs/security.md). To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Troubleshooting

| Symptom | Check |
|---------|--------|
| API cannot reach DB/Redis | `DATABASE_URL` / `REDIS_URL` host vs Compose service names |
| Analytics 503 | Ensure migrations through `gateway_request_events` are applied (`npm run prisma:deploy`) |
| Advanced rate-limit fields rejected / missing | Apply `20260322070000_advanced_rate_limiting` via `prisma:deploy` |
| Gateway blocked upstream | SSRF rules; use public HTTPS URLs |
| Invite email not arriving | SMTP optional — use Gmail/mailto/copy-link first |
| Web CORS errors | `CORS_ORIGIN` must match the web origin |

Full guide: [docs/troubleshooting.md](docs/troubleshooting.md).

## Documentation index

- [Installation](docs/installation.md)
- [Architecture](docs/architecture.md)
- [Environment variables](docs/environment.md)
- [Docker](docs/docker.md)
- [Database](docs/database.md)
- [Gateway](docs/gateway.md)
- [API keys](docs/api-keys.md)
- [Rate limits](docs/rate-limits.md)
- [Webhooks](docs/webhooks.md)
- [Monitoring](docs/monitoring.md)
- [Analytics export](docs/analytics-export.md)
- [Organizations](docs/organizations.md)
- [Invitations & email](docs/invitations-email.md)
- [Security notes](docs/security.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Code of conduct](CODE_OF_CONDUCT.md)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, PR expectations, testing, and migration safety. By participating, you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

This project is licensed under the **MIT License**. See [LICENSE](LICENSE).

Copyright (c) 2026 RateGuard Lite contributors.

## Scope and known gaps

**Included:** auth and sessions, organizations/RBAC, projects, API keys, Policy Studio (core + advanced rate-limit configuration), upstream gateway, analytics/monitoring/export, Rate Limit & Quota Center (live Redis snapshots + historical rejection trends), invitations and optional SMTP, project webhooks, themed responsive dashboard (EN/FA), CI/Compose hardening, and advanced rate limiting (multi-window, burst, quotas, granular rules, Redis Lua atomics, standard rate-limit headers).

**Not included:** billing and hosted SaaS remain out of scope.
