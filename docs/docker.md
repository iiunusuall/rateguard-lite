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

- PostgreSQL, Redis, and the API publish ports bound to **`127.0.0.1` only** so a host-run API or browser can reach them during local development without exposing them on the LAN.
- Production deployments should **not** publish database or Redis ports at all (remove the `ports:` mappings or place the stack on a private network). The API reaches `postgres` / `redis` over the Compose network using service DNS names.
- Redis requires `REDIS_PASSWORD` (`requirepass`). Unauthenticated clients outside that password cannot use the cache, including other hosts that might otherwise reach a published port.
- To expose the API on a LAN intentionally, change the `api` ports mapping from `127.0.0.1:${API_PORT:-3000}:3000` to `${API_PORT:-3000}:3000`, then put TLS in front. Do not publish Postgres or Redis on `0.0.0.0`.
- Default Compose `CORS_ORIGIN` is `http://localhost:3001`, which matches the host-run web UI. Set `CORS_ORIGIN` to the real browser origin when the UI is not served from that local origin.

## Required secrets / variables

Before `docker compose up` (including postgres alone):

| Variable | Required | Notes |
|----------|----------|--------|
| `POSTGRES_PASSWORD` | **Yes** | No weak default — set in `.env` |
| `REDIS_PASSWORD` | **Yes** | Required by Compose Redis AUTH — set in `.env` |
| `JWT_SECRET` | **Yes** (for `api`) | ≥ 32 characters |
| `CORS_ORIGIN` | Recommended | Default `http://localhost:3001` for the local web UI |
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

Host API uses `DATABASE_URL` / `REDIS_URL` pointing at `localhost` (published on loopback). `REDIS_URL` must include the Redis password, for example `redis://:PASSWORD@localhost:6379`.

**Windows / PowerShell:** same commands work from the repo root when Docker Desktop is running.

### API in Compose

1. Set `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, and `JWT_SECRET` in `.env`.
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

Inside the API container, database/redis hosts are `postgres` and `redis` (override with `API_DATABASE_URL` / `API_REDIS_URL` if needed). The default in-compose `REDIS_URL` is `redis://:REDIS_PASSWORD@redis:6379`.

## Backups

`npm run db:backup` and `npm run db:restore` run `pg_dump -Fc` / `pg_restore` inside the Postgres container. See [database.md](database.md). They do not print database passwords and they do not drop the database. Restore only a trusted operator backup. The SHA-256 sidecar detects corruption and does not prove who created the archive. Archive object types are not allowlisted, and restore runs as the configured database role (a superuser in the default Compose setup).

## Migrations in containers

- Default API container **does not** run `prisma migrate deploy` on every start (`PRISMA_MIGRATE_ON_START=false`).
- Safe production pattern: run migrate as a discrete deploy step (CI job, one-off container with `npx --no-install prisma migrate deploy`, or host `npm run prisma:deploy`) **before** or **as** rolling the new API revision, then start the API with migrate-on-start left off.
- The production API image includes the Prisma CLI, schema, `prisma.config.ts`, and migrations. Do not use `npx prisma@7` inside that image; that form downloads the CLI at runtime.
- `prisma migrate deploy` is idempotent for already-applied migrations, but treating it as an uncontrolled every-boot side effect is discouraged when you want deliberate operator approval.

## Health checks

| Service | Check |
|---------|--------|
| Postgres | `pg_isready` |
| Redis | `redis-cli` ping with `REDIS_PASSWORD` |
| API | `GET http://127.0.0.1:3000/v1/health/ready` — Compose requires HTTP success |

`GET /v1/health` returns **HTTP 200** with `status: "degraded"` when Postgres or Redis is down (so the dashboard can show a warning). For load balancers and container health checks, use `GET /v1/health/ready`: it returns **200** only when both dependencies respond and **503** otherwise. A listening process alone is not readiness.

`depends_on` waits for postgres/redis healthy before starting the API.

## Operator migration notes (Compose changes)

If you already run older Compose files:

1. Ensure `.env` defines **`POSTGRES_PASSWORD`** and **`REDIS_PASSWORD`** (Compose will fail without them).
2. Port bindings use `127.0.0.1` — remote machines cannot reach DB, Redis, or the API on the host IP unless you intentionally change the API mapping.
3. Redis now requires AUTH. Recreate the Redis container after setting `REDIS_PASSWORD`, and update host `REDIS_URL` to include the password. Existing Redis volumes are kept.
4. API no longer migrates on start unless `PRISMA_MIGRATE_ON_START=true`.
5. Existing volumes are unchanged; do not delete them unless you intend to wipe data.

This phase does not recreate or stop your running containers for you.
