# Environment variables

Authoritative placeholders live in the root `.env.example`. Do not commit real `.env` files.

## Core

| Variable | Notes |
|----------|--------|
| `NODE_ENV` | `development` / `test` / `production` |
| `PORT` | API listen port (default `3000`) |
| `DATABASE_URL` | PostgreSQL URL for host-run API |
| `REDIS_URL` | Redis URL for host-run API. With Compose Redis AUTH, use `redis://:PASSWORD@localhost:6379`. |
| `JWT_SECRET` | Required; use a long random secret (≥ 32 chars) |
| `JWT_EXPIRES_IN` | e.g. `1h` |
| `CORS_ORIGIN` | Explicit web origin(s), e.g. `http://localhost:3001`. **Must not be `*` in production** (startup fails). Comma-separated allowlist supported. |
| `AUTH_RATE_LIMIT_PER_MINUTE` | Auth endpoint throttle per IP. In production, Redis outages fail closed (503). |
| `TRUST_PROXY` | Optional `true` to trust `X-Forwarded-For` for `req.ip` (CLIENT_IP rate-limit + auth throttle). Default off. **Requires `TRUSTED_PROXIES`.** Bare hop-count trust is rejected at startup. |
| `TRUSTED_PROXIES` | Comma-separated proxy IPs/CIDRs (or Express named ranges `loopback`, `linklocal`, `uniquelocal`). Required when `TRUST_PROXY=true`. Rejects `*`, individual CIDRs broader than **IPv4 `/8`** or **IPv6 `/16`**, and combinations that collectively cover an entire address family (e.g. `0.0.0.0/1,128.0.0.0/1`). Documented private ranges such as `10.0.0.0/8` remain allowed. Named `linklocal` / `uniquelocal` keep Express semantics (broad private/link-local peer sets) — prefer pinning the edge LB CIDR in production. |

### Migration notes (`TRUST_PROXY`)

If you previously set only `TRUST_PROXY=true`, startup will now fail until you add `TRUSTED_PROXIES` listing your edge proxy addresses (for example the Docker/Kubernetes ingress CIDR, or `loopback` for a local reverse proxy on the same host). Without both settings, RateGuard uses the TCP peer address and ignores forwarded headers. Over-broad allowlists (`/0`, `/1`, covering pairs, or unions of `/8`s that fill all of IPv4) are rejected at startup.

## Gateway

| Variable | Notes |
|----------|--------|
| `GATEWAY_ALLOW_LOOPBACK` | Allow loopback upstreams for local tests only. **Rejected when `NODE_ENV=production`.** |
| `GATEWAY_MAX_BODY_BYTES` | Max proxied request/response body size (default 1 MiB) |

## Analytics

| Variable | Notes |
|----------|--------|
| `ANALYTICS_RETENTION_DAYS` | Opportunistic prune of old events (default 90) |

## Encryption (webhooks and Upstream Bearer)

| Variable | Notes |
|----------|--------|
| `ENCRYPTION_KEY` | Optional until you store a webhook signing secret **or** an Upstream Bearer token. 32-byte key as base64 or 64-char hex. Startup **rejects a non-empty key that is not exactly 32 bytes**. Encrypts both webhook signing secrets and Upstream Bearer tokens at rest (AES-256-GCM). Never reuse `JWT_SECRET`. Escrow this key with backups — loss makes those secrets unrecoverable. Creating a webhook or saving Bearer auth fails closed (503) when the key is unset. |
| `WEBHOOK_DELIVERY_RETENTION_DAYS` | How long webhook delivery-attempt rows are kept before opportunistic prune (default 30, minimum 1). |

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
| `REDIS_PASSWORD` | **Required** — Compose Redis `requirepass`; no weak default |
| `POSTGRES_PORT` / `REDIS_PORT` | Host loopback publish ports (default 5432 / 6379) |
| `API_DATABASE_URL` | Optional override when API runs in Compose (`…@postgres:5432…`) |
| `API_REDIS_URL` | Optional override (`redis://:PASSWORD@redis:6379`) |
| `API_PORT` | Host loopback publish port for the API container (default 3000) |
| `PRISMA_MIGRATE_ON_START` | `true` to run `migrate deploy` on API container start (default `false`) |

When the API runs **inside** Compose, use service DNS names for DB/Redis unless you set `API_*` overrides. See [docker.md](docker.md).

## Web

| Variable | Notes |
|----------|--------|
| `NEXT_PUBLIC_API_URL` | Browser cookie-session API base. Development default `http://localhost:3000`. In production, leave unset (or set to empty) for same-origin relative `/v1/...` behind a reverse proxy; or set the absolute API origin for a self-hosted split deploy and allowlist that web origin in API `CORS_ORIGIN`. |
| `NEXT_PUBLIC_GATEWAY_API_URL` | Optional public API origin shown in Gateway curl examples (independent of cookie sessions). |
| `RATEGUARD_API_PROXY_ORIGIN` | Optional Next.js server rewrite target for `/v1/*` (absolute `https://` origin only). Used when the web process must proxy to a separate API origin; not required when your reverse proxy already routes `/v1` to Nest. |

Configured in `apps/web` env (for example `.env.local`), not via SMTP secrets.

## CI

GitHub Actions supplies isolated temporary `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, and `ENCRYPTION_KEY` values for tests only. Never reuse CI fixtures in production.

The **PostgreSQL concurrency** job uses a disposable database named `rateguard_phase10101` with `RATEGUARD_PG_CONCURRENCY=1` and `RATEGUARD_PG_CONCURRENCY_REQUIRED=1`. The default unit-test job leaves those flags unset so concurrency specs stay skipped there.
