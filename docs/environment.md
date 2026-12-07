# Environment variables

Authoritative placeholders live in the root `.env.example`. Do not commit real `.env` files.

## Core

| Variable | Notes |
|----------|--------|
| `NODE_ENV` | `development` / `test` / `production` |
| `PORT` | API listen port (default `3000`) |
| `DATABASE_URL` | PostgreSQL URL for host-run API |
| `REDIS_URL` | Redis URL for host-run API |
| `JWT_SECRET` | Required; use a long random secret (≥ 32 chars) |
| `JWT_EXPIRES_IN` | e.g. `1h` |
| `CORS_ORIGIN` | Explicit web origin(s), e.g. `http://localhost:3001`. **Must not be `*` in production** (startup fails). Comma-separated allowlist supported. |
| `AUTH_RATE_LIMIT_PER_MINUTE` | Auth endpoint throttle per IP. In production, Redis outages fail closed (503). |
| `TRUST_PROXY` | Optional `true` to trust one reverse-proxy hop for `req.ip` (CLIENT_IP rate-limit rules). Default off. |

## Gateway

| Variable | Notes |
|----------|--------|
| `GATEWAY_ALLOW_LOOPBACK` | Allow loopback upstreams for local tests only. **Rejected when `NODE_ENV=production`.** |
| `GATEWAY_MAX_BODY_BYTES` | Max proxied request/response body size (default 1 MiB) |

## Analytics

| Variable | Notes |
|----------|--------|
| `ANALYTICS_RETENTION_DAYS` | Opportunistic prune of old events (default 90) |

## Encryption (webhooks)

| Variable | Notes |
|----------|--------|
| `ENCRYPTION_KEY` | Optional until webhooks are used. 32-byte key as base64 or 64-char hex. Encrypts webhook signing secrets at rest. Never reuse `JWT_SECRET`. Escrow this key with backups — loss makes stored webhook secrets unrecoverable. |

## Invitations, password reset & email

| Variable | Notes |
|----------|--------|
| `INVITATION_EXPIRES_DAYS` | Invite lifetime (default 7) |
| `WEB_APP_URL` | Trusted base for invite **and password-reset** links (never derived from request Host) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | Optional SMTP (invitations + password reset) |
| `SMTP_USER` / `SMTP_PASS` | Optional; both required together |
| `SMTP_FROM` | From address when SMTP enabled |

Without SMTP, invitation copy-link sharing still works. In **production**, password-reset emails require SMTP; if SMTP is not configured, the API returns a generic response and **does not create** a reset token. Development/test may still return a `resetToken` testing hook.

## Docker Compose

| Variable | Notes |
|----------|--------|
| `POSTGRES_USER` / `POSTGRES_DB` | Defaults `rateguard` / `rateguard_lite` |
| `POSTGRES_PASSWORD` | **Required** — no weak Compose default |
| `POSTGRES_PORT` / `REDIS_PORT` | Host loopback publish ports (default 5432 / 6379) |
| `API_DATABASE_URL` | Optional override when API runs in Compose (`…@postgres:5432…`) |
| `API_REDIS_URL` | Optional override (`redis://redis:6379`) |
| `API_PORT` | Host publish port for the API container |
| `PRISMA_MIGRATE_ON_START` | `true` to run `migrate deploy` on API container start (default `false`) |

When the API runs **inside** Compose, use service DNS names for DB/Redis unless you set `API_*` overrides. See [docker.md](docker.md).

## Web

| Variable | Notes |
|----------|--------|
| `NEXT_PUBLIC_API_URL` | Browser-facing API base (default `http://localhost:3000`) |

Configured in `apps/web` env (for example `.env.local`), not via SMTP secrets.

## CI

GitHub Actions supplies isolated temporary `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, and `ENCRYPTION_KEY` values for tests only. Never reuse CI fixtures in production.
