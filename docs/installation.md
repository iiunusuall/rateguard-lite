# Installation & quick start

## Prerequisites

- Node.js ≥ 26.13.0
- npm
- Docker Engine + Compose plugin (for PostgreSQL and Redis)

## Steps

1. Clone the repository and enter the root directory.
2. Copy environment defaults:

```bash
cp .env.example .env
```

PowerShell:

```powershell
Copy-Item .env.example .env
```

3. Set at least **`POSTGRES_PASSWORD`**, **`REDIS_PASSWORD`**, and **`JWT_SECRET`** (≥ 32 chars) in `.env`. Align `DATABASE_URL` with `POSTGRES_*` and put the Redis password in `REDIS_URL` (`redis://:PASSWORD@localhost:6379`). Compose will not start Postgres or Redis without those passwords.
4. Start data stores:

```bash
docker compose up -d postgres redis
```

Postgres/Redis/API Compose ports listen on **localhost only** by default (see [docker.md](docker.md)).

5. Install dependencies from the monorepo root:

```bash
npm install
```

6. Generate the Prisma client and apply migrations:

```bash
npm run prisma:generate
npm run prisma:deploy
```

7. Start the API and web apps:

```bash
npm run dev:api
npm run dev:web
```

- API: http://localhost:3000
- Web: http://localhost:3001

Register the first account in the UI. Registration creates a personal organization and default project.

Confirm the API is ready with `GET http://localhost:3000/v1/health/ready`. `GET /v1/health` is a dashboard summary and can return HTTP 200 with `"status":"degraded"`.

After the first successful migrate, take a host backup with `npm run db:backup`. Restore is a separate host CLI command and is destructive; see [database.md](database.md).

### Optional features

- **Webhooks and Upstream Bearer:** set `ENCRYPTION_KEY` (32-byte base64 or 64-char hex) before storing either secret. Apply migrations through `20261211050000_upstream_health` (and `20261211060000_webhook_delivery_attempts` for delivery history) if they are not already deployed.
- **Pending invitation normalized-email uniqueness:** apply `20261211100000_pending_invitation_normalized_email` after the read-only preflight in [production-migrations.md](production-migrations.md) returns zero rows. Fresh installs that already ran `npm run prisma:deploy` include this migration automatically.
- **Email (invites + production password reset):** configure `SMTP_*` and `WEB_APP_URL`.

## Production-oriented commands

```bash
npm run build
npm run start:prod -w @rateguard/api
npm run start -w @rateguard/web
```

Prefer a process manager and **TLS reverse proxy** in real deployments.

Self-hosted production web topologies:

1. **Same public origin (recommended):** terminate TLS at the proxy; serve the Next.js UI from that origin; route `/v1/*` to the Nest API. Leave `NEXT_PUBLIC_API_URL` unset so the browser uses relative `/v1/...`.
2. **Split hosts:** set `apps/web` `NEXT_PUBLIC_API_URL` to the public API origin and set API `CORS_ORIGIN` / `WEB_APP_URL` to the web origin.

Apply migrations with `npm run prisma:deploy` before starting a new API revision (`PRISMA_MIGRATE_ON_START` defaults to `false`). See [docker.md](docker.md), [database.md](database.md), [production-migrations.md](production-migrations.md), and [security.md](security.md).

## Continuous integration

Pull requests and pushes to `main` run `.github/workflows/ci.yml`:

- **Build and test** — install, shared build, Prisma generate, API unit tests (PostgreSQL concurrency specs stay skipped here), migrate + API e2e (Postgres 16 + Redis 7), web Vitest, API build, web build.
- **PostgreSQL concurrency** — separate job against an isolated disposable Postgres database; runs invitation and default-policy concurrency specs with `RATEGUARD_PG_CONCURRENCY=1` and `RATEGUARD_PG_CONCURRENCY_REQUIRED=1` (missing gate fails the job instead of silently skipping).

See the workflow file for CI-only environment variables. Never reuse CI fixtures in production.
