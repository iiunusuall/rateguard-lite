# Docker deployment

## What Compose provides

Root `docker-compose.yml` defines:

| Service | Image / build | Purpose |
|---------|---------------|---------|
| `postgres` | `postgres:16-alpine` | Primary database |
| `redis` | `redis:7-alpine` | Rate-limit counters |
| `api` | build `apps/api/Dockerfile` | NestJS API container |

Named volumes `postgres_data` and `redis_data` preserve data across restarts.

## What Compose does **not** start

- **Web (`apps/web`)** is not a Compose service. Run Next.js on the host or behind your own reverse proxy / process manager.
- There is no bundled Nginx/Caddy / TLS terminator in this repository.

## Networking (important)

- PostgreSQL and Redis publish ports bound to **`127.0.0.1` only** so a host-run API can reach them during local development without exposing them on the LAN.
- Production deployments should **not** publish database or Redis ports at all (remove the `ports:` mappings or place the stack on a private network). The API reaches `postgres` / `redis` over the Compose network using service DNS names.
- The API service may publish `3000` for local use; put TLS termination in front for real deployments.

## Required secrets / variables

Before `docker compose up` (including postgres alone):

| Variable | Required | Notes |
|----------|----------|--------|
| `POSTGRES_PASSWORD` | **Yes** | No weak default — set in `.env` |
| `JWT_SECRET` | **Yes** (for `api`) | ≥ 32 characters |
| `CORS_ORIGIN` | Recommended | Default `http://localhost:3001` |
| `WEB_APP_URL` | Recommended | Invite / password-reset links |
| `ENCRYPTION_KEY` | Before webhooks **or** Upstream Bearer tokens | 32-byte key; never reuse `JWT_SECRET`. A non-empty invalid key fails API startup. |
| `SMTP_*` | Optional | Invitations + production password-reset email |
| `PRISMA_MIGRATE_ON_START` | Optional | Default `false` — see migrations below |

Copy `.env.example` → `.env` and replace placeholders. Never commit real `.env` values.

## Common workflows

### Local development (recommended)

```bash
docker compose up -d postgres redis
npm run prisma:generate
npm run prisma:deploy
npm run dev:api
npm run dev:web
```

Host API uses `DATABASE_URL` / `REDIS_URL` pointing at `localhost` (published on loopback).

**Windows / PowerShell:** same commands work from the repo root when Docker Desktop is running.

### API in Compose

1. Set `POSTGRES_PASSWORD` and `JWT_SECRET` in `.env`.
2. Apply migrations **explicitly** (preferred):

```bash
docker compose up -d postgres redis
# Host-run migrate against published localhost ports:
npm run prisma:deploy
docker compose up -d api
```

Or, only if you intentionally want migrate-on-start:

```bash
# .env
PRISMA_MIGRATE_ON_START=true
docker compose up -d
```

3. Set `CORS_ORIGIN` / `WEB_APP_URL` to the URL where you serve the web UI.
4. Set `ENCRYPTION_KEY` before creating webhooks or Upstream Bearer tokens. `SMTP_*` remains optional for email.

Inside the API container, database/redis hosts are `postgres` and `redis` (override with `API_DATABASE_URL` / `API_REDIS_URL` if needed).

## Backups

`npm run db:backup` and `npm run db:restore` run `pg_dump -Fc` / `pg_restore` inside the Postgres container. See [database.md](database.md). They do not print database passwords and they do not drop the database. Restore only a trusted operator backup. The SHA-256 sidecar detects corruption and does not prove who created the archive. Archive object types are not allowlisted, and restore runs as the configured database role (a superuser in the default Compose setup).

## Migrations in containers

- Default API container **does not** run `prisma migrate deploy` on every start (`PRISMA_MIGRATE_ON_START=false`).
- Safe production pattern: run migrate as a discrete deploy step (CI job, one-off container, or host `npm run prisma:deploy`) **before** or **as** rolling the new API revision, then start the API with migrate-on-start left off.
- `prisma migrate deploy` is idempotent for already-applied migrations, but treating it as an uncontrolled every-boot side effect is discouraged when you want deliberate operator approval.

## Health checks

| Service | Check |
|---------|--------|
| Postgres | `pg_isready` |
| Redis | `redis-cli ping` |
| API | `GET http://127.0.0.1:3000/v1/health/ready` — Compose requires HTTP success |

`GET /v1/health` returns **HTTP 200** with `status: "degraded"` when Postgres or Redis is down (so the dashboard can show a warning). For load balancers and container health checks, use `GET /v1/health/ready`: it returns **200** only when both dependencies respond and **503** otherwise. A listening process alone is not readiness.

`depends_on` waits for postgres/redis healthy before starting the API.

## Operator migration notes (Compose changes)

If you already run older Compose files:

1. Ensure `.env` defines **`POSTGRES_PASSWORD`** (Compose will fail without it).
2. Port bindings now use `127.0.0.1` — remote machines can no longer reach DB/Redis on the host IP (intentional).
3. API no longer migrates on start unless `PRISMA_MIGRATE_ON_START=true`.
4. Existing volumes are unchanged; do not delete them unless you intend to wipe data.

This phase does not recreate or stop your running containers for you.
