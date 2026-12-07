# Contributing to RateGuard Lite

Thanks for helping improve this self-hosted API gateway project.

## Prerequisites

- Node.js ≥ 26.13.0
- npm 10+
- Docker (PostgreSQL 16 + Redis 7)

## Repository layout

| Path | Role |
|------|------|
| `apps/api` | NestJS API, Prisma, Redis, gateway |
| `apps/web` | Next.js dashboard |
| `packages/shared` | Shared TypeScript DTOs |
| `docs/` | Operator and developer documentation |

## Development setup

1. Fork and clone the repository.
2. From the monorepo root: `cp .env.example .env` (PowerShell: `Copy-Item .env.example .env`) and set local secrets (never commit them).
3. `docker compose up -d postgres redis`
4. `npm install`
5. `npm run prisma:generate && npm run prisma:deploy`
6. `npm run dev:api` and `npm run dev:web` (separate terminals)

- API: http://localhost:3000  
- Web: http://localhost:3001  

See [docs/installation.md](docs/installation.md) and [docs/environment.md](docs/environment.md).

## Branch & pull requests

- Create a focused branch per change.
- Keep PRs reviewable: one concern when practical.
- Describe **why** the change exists and how you tested it.
- Do not include secrets, `.env` files, database dumps, or production backups.
- Do not force-push shared branches without coordination.
- Link related issues when applicable.

## Code style

- Follow existing NestJS / Next.js / TypeScript patterns in the tree.
- Prefer clear names and small modules over speculative abstractions.
- Match surrounding formatting; run workspace lint/tests when available.
- Shared DTOs belong in `packages/shared` when both API and web need them.

## TypeScript conventions

- Prefer explicit types at module boundaries.
- Reuse Prisma enums and shared unions instead of inventing parallel string unions.
- Avoid `any` unless interfacing with a truly untyped boundary (and keep it localized).

## Testing expectations

- Add or update unit tests for new logic (especially security-sensitive paths and rate limiting).
- For API behavior that needs Postgres/Redis, extend e2e when practical (`npm run test:e2e`).
- Frontend: Vitest for helpers/i18n; keep Monitoring/Members regressions covered.
- Do not send real email or hit real third-party SMTP in automated tests — mock transports.
- Before opening a PR, run what you can from the monorepo root:

```bash
npm test
npm run test:e2e
npm run test -w @rateguard/web
npm run build:shared
npm run build:api
# stop Next.js on :3001 first:
npm run build:web
```

CI (`.github/workflows/ci.yml`) runs these classes of checks on `main` PRs/pushes when the workflow is present in the published repository.

## Database migration safety

- Prefer **no** migration when existing fields suffice.
- New migrations must be additive and reviewed in the PR (include the SQL path under `apps/api/prisma/migrations/`).
- Never rewrite applied historical migrations.
- Never reset shared or production databases.
- Document required `npm run prisma:deploy` steps in the PR.
- Fresh contributor databases should apply **all** shipped migrations via `prisma:deploy`. Existing shared databases need backup + review before deploy — see [docs/database.md](docs/database.md).

## Security-sensitive changes

Extra care for auth, RBAC, gateway SSRF, key hashing, invitation tokens, exports, webhooks, encryption, and rate limiting:

- No secret logging
- No raw key/token persistence
- Preserve tenant isolation tests
- Document threat notes in the PR when relevant

Report vulnerabilities per [SECURITY.md](SECURITY.md) — do not open public issues for undisclosed security bugs.

## Bug reports

Include:

- RateGuard Lite version / commit
- OS and Node version
- Steps to reproduce
- Expected vs actual behavior
- Relevant logs **with secrets redacted**

## Feature proposals

Open an issue describing the use case, self-hosted impact, and why it fits RateGuard Lite’s scope (no billing/payment features). Note: advanced rate-limit **dashboard** UI is a known gap; API support already exists — see [docs/rate-limits.md](docs/rate-limits.md).

## Code of conduct

Participation is governed by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## License

By contributing, you agree that your contributions are licensed under the MIT License — see [LICENSE](LICENSE).
