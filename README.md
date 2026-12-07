# RateGuard Lite

[![CI](https://github.com/iiunusuall/rateguard-lite/actions/workflows/ci.yml/badge.svg)](https://github.com/iiunusuall/rateguard-lite/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Self-hosted API gateway control plane** — authenticate API keys, enforce rate limits, proxy upstream traffic, and operate the whole stack from a local dashboard.

RateGuard Lite sits in front of your APIs: clients send requests with an API key, the gateway validates the key, applies Redis-backed rate-limit policy, and forwards traffic to your upstream services. Operators manage organizations, projects, keys, policies, upstreams, webhooks, and analytics from a Graphite × Electric Violet dashboard with English (LTR) and Persian (RTL).

![RateGuard Lite dashboard](docs/screenshots/dashboard.png)

> This repository is designed for **self-hosted** deployments. There is no public hosted RateGuard Lite cloud product claimed by this project.

## Why it exists

Teams often need:

- Per-key and per-project rate limits (including multi-window and quota controls)
- A safe place to mint and revoke API keys
- Visibility into gateway traffic (successes, auth failures, rate limits, upstream errors)
- Multi-user organizations without building auth/RBAC from scratch

RateGuard Lite packages those pieces into one monorepo you run on your own infrastructure.

## How a request flows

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

## Main features

- **Organizations & RBAC** — OWNER / ADMIN / MEMBER roles
- **Projects** — tenant-scoped containers for keys, policies, upstreams, webhooks
- **API keys** — hashed at rest; raw key shown once at creation
- **Rate-limit policies** — atomic Redis Lua fixed windows, with an in-dashboard Policy Studio for advanced windows, burst, quotas, and granular rules
- **Advanced rate limiting** — multi-window limits, burst protection, long-term quotas, granular rules (API key / user / client IP / endpoint), IETF-style response headers
- **API gateway** — SSRF-aware upstream proxy with DNS IP pinning
- **Command-center dashboard** — KPI cards, traffic/error charts, platform health, and recent activity
- **Monitoring & analytics** — traffic, performance, endpoints, errors, API keys, and upstreams views from recorded gateway events
- **Analytics export** — CSV and JSON downloads (sanitized, bounded)
- **Webhooks** — one HTTPS endpoint per project for rate-limit / upstream / gateway errors (HMAC-signed)
- **Invitations & membership** — secure invite links, role changes, audit log
- **Invitation sharing** — Gmail compose, mailto, Web Share, copy-link; optional SMTP
- **Themes & i18n** — Light / Dark / System themes; English (LTR) and Persian (RTL)
- **CI** — GitHub Actions build/test with Postgres 16 + Redis 7

### Dashboard coverage note

Project **Policies** (Policy Studio) covers core and advanced policy fields available in the API. Some analytics pages still rely on existing aggregation endpoints (for example endpoint rankings are derived from status codes and recent activity, not a fabricated top-endpoints API). See [docs/rate-limits.md](docs/rate-limits.md) and [docs/monitoring.md](docs/monitoring.md).

## Architecture

| Path | Role |
|------|------|
| `apps/api` | NestJS 12 API, Prisma 7, Redis rate limiting, gateway |
| `apps/web` | Next.js 15 App Router dashboard (Tailwind v4, light/dark themes) |
| `packages/shared` | Shared TypeScript DTOs |

**Stack:** Node.js ≥ 26.13, PostgreSQL 16, Redis 7, npm workspaces.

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

Edit `.env`: set **`POSTGRES_PASSWORD`** (required by Compose — no weak default), `JWT_SECRET` (≥ 32 chars), and confirm `CORS_ORIGIN=http://localhost:3001`. Align `DATABASE_URL` credentials with `POSTGRES_*`.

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

See [docs/environment.md](docs/environment.md) and root [`.env.example`](.env.example).

Critical variables:

| Variable | Purpose |
|----------|---------|
| `POSTGRES_PASSWORD` | Required for Compose Postgres (no default) |
| `DATABASE_URL` | PostgreSQL (host-run API → `localhost`) |
| `REDIS_URL` | Redis |
| `JWT_SECRET` | Session signing secret |
| `CORS_ORIGIN` / `WEB_APP_URL` | Browser origin / invite & reset links |
| `ENCRYPTION_KEY` | Webhook secret encryption (optional until webhooks) |
| `TRUST_PROXY` | Opt-in reverse-proxy trust for `req.ip` (CLIENT_IP rules) |
| `SMTP_*` | Optional invitation + production password-reset email |

Never commit real secrets. Do not derive invitation URLs from request `Host` headers — use `WEB_APP_URL`.

## Database migrations

Migrations live under `apps/api/prisma/migrations/` (init through `20260322070000_advanced_rate_limiting`).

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

**Included:** auth and sessions, organizations/RBAC, projects, API keys, Policy Studio (core + advanced rate-limit configuration), upstream gateway, analytics/monitoring/export, invitations and optional SMTP, project webhooks, themed responsive dashboard (EN/FA), CI/Compose hardening, and advanced rate limiting (multi-window, burst, quotas, granular rules, Redis Lua atomics, standard rate-limit headers).

**Not included:** billing and hosted SaaS remain out of scope. Some analytics surfaces are limited by available backend aggregations (no fabricated percentile or global endpoint ranking APIs).
