# RateGuard Lite

Lightweight API key management and rate limiting backend built with NestJS, Prisma, PostgreSQL, and Redis.

## Stack

- Node.js **26 LTS (Lithium)** (`>=26.13.0`)
- NestJS **12.x**
- PostgreSQL 16 + **Prisma 7.10.x** (stable; do **not** use Prisma 8 RC)
- Redis 7 with **Fixed Window** counters (atomic Lua)
- Jest + Supertest
- Docker Compose

## Rate limiting model

- Algorithm: **Fixed Window**
- Minute window key: `rl:min:{apiKeyId}:{yyyyMMddHHmm}` (UTC)
- Day window key: `rl:day:{apiKeyId}:{yyyyMMdd}` (**UTC Calendar Day**)
- Daily quota resets at **UTC midnight**
- Minute + day checks run in **one Redis Lua script** (atomic). Denied requests do **not** increment counters.
- `lastUsedAt` is updated at most once every **60 seconds** to reduce Postgres write load

## Quick start

### 1) Install dependencies

```bash
npm install
cp .env.example .env
```

### 2) Start infrastructure

```bash
docker compose up -d postgres redis
npx prisma@7 migrate deploy
npx prisma@7 generate
```

### 3) Run the API

```bash
npm run start:dev
```

Health check:

```bash
curl http://localhost:3000/v1/health
```

### Full stack with Docker

```bash
docker compose up --build
```

## Environment

See `.env.example`:

| Variable | Description |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Redis connection string |
| `JWT_SECRET` | At least 32 characters |
| `JWT_EXPIRES_IN` | Access token lifetime (default `1h`) |
| `AUTH_RATE_LIMIT_PER_MINUTE` | Brute-force guard for auth routes |

## API overview

### Auth

```bash
curl -X POST http://localhost:3000/v1/auth/register \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"dev@example.com\",\"password\":\"password123\"}"

curl -X POST http://localhost:3000/v1/auth/login \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"dev@example.com\",\"password\":\"password123\"}"
```

### API keys (JWT)

```bash
curl -X POST http://localhost:3000/v1/api-keys \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"my-key\",\"requestsPerMinute\":60,\"requestsPerDay\":10000}"
```

`rawKey` is returned **once** on create/rotate.

### Protected + rate limited

```bash
curl http://localhost:3000/v1/protected/ping \
  -H "X-API-Key: <rawKey>"
```

Rate-limit headers:

- `X-RateLimit-Limit-Minute`
- `X-RateLimit-Remaining-Minute`
- `X-RateLimit-Limit-Day`
- `X-RateLimit-Remaining-Day`
- `Retry-After` on `429`

### Usage

```bash
curl http://localhost:3000/v1/api-keys/<id>/usage \
  -H "Authorization: Bearer <token>"
```

## Scripts

| Script | Purpose |
|---|---|
| `npm run start:dev` | Dev server |
| `npm run build` | Compile |
| `npm test` | Unit tests |
| `npm run test:e2e` | End-to-end tests (includes concurrency when infra is up) |
| `npm run prisma:migrate` | Create/apply migrations via `prisma@7` |
| `npm run prisma:deploy` | Apply migrations (prod) via `prisma@7` |

## Security notes

- Passwords hashed with bcrypt
- API keys stored as SHA-256 hashes only
- JWT required for key management
- Auth endpoints are IP rate-limited
- Helmet + validation whitelist enabled
- Prisma CLI pinned to v7 (`npx prisma@7`) to avoid Prisma 8 RC
