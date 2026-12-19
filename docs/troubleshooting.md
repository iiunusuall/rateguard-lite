# Troubleshooting

## API will not start / health degraded

- Confirm Postgres and Redis containers are healthy: `docker compose ps`
- Verify `DATABASE_URL` and `REDIS_URL` for **host** vs **in-compose** networking
- Check `JWT_SECRET` is set
- `GET /v1/health` may return HTTP 200 with `"status":"degraded"` when a dependency is down. Use `GET /v1/health/ready` for readiness: **200** only when Postgres and Redis both respond, otherwise **503**.

## Database

- Host API: `DATABASE_URL` must use `localhost` and the Compose Postgres password.
- In-compose API: host must be `postgres`, not `localhost`.
- `docker compose ps` should show `rateguard-postgres` healthy. `POSTGRES_PASSWORD` is required before Compose will start Postgres.
- Backup and restore run on the host: `npm run db:backup` and `npm run db:restore -- --file backups/<file>.dump --confirm <database>`. See [database.md](database.md).

## Redis

- Compose Redis requires `REDIS_PASSWORD`. Recreate the Redis container after adding or changing it.
- Host API: `REDIS_URL=redis://:PASSWORD@localhost:6379`.
- In-compose API: default `REDIS_URL` is `redis://:PASSWORD@redis:6379`.
- An unauthenticated `redis-cli ping` fails after AUTH is enabled. Use `docker compose exec redis redis-cli -a "$REDIS_PASSWORD" --no-auth-warning ping`.
- Redis AUTH failures surface as API Redis connection errors; production rate limits fail closed (503).

## Migrations

- Host: `npm run prisma:deploy` from the repo root after `npm run prisma:generate`.
- Production API image: `docker compose run --rm --no-deps api sh -c "npx --no-install prisma migrate deploy"`. The image already contains the Prisma CLI; do not download it with `npx prisma@7` at container start.
- If migrate fails, read the Prisma error, confirm `DATABASE_URL`, and do not mark migrations applied by hand. Invitation uniqueness failures are documented in [production-migrations.md](production-migrations.md).

## Web cannot call API (CORS / network)

- `CORS_ORIGIN` must match the browser origin (default web: `http://localhost:3001`). In development and test, `localhost` and `127.0.0.1` on that same port are both accepted. Production allowlists stay exact.
- Development: `NEXT_PUBLIC_API_URL` must point at the reachable API (default `http://localhost:3000`).
- Production: either same-origin `/v1` behind a reverse proxy (leave `NEXT_PUBLIC_API_URL` unset) or set `NEXT_PUBLIC_API_URL` to the API origin for a split-host deploy.

## Analytics returns 503

Apply the Phase 4 migration that creates `GatewayRequestEvent`, then restart the API.

## Gateway upstream errors / blocked URL

- Use a public `https://` base URL
- Private IP / localhost targets are blocked unless `GATEWAY_ALLOW_LOOPBACK=true` (tests only)

## Invitation email issues

1. Prefer Gmail / mailto / copy-link — no SMTP required
2. If using SMTP, verify host, port, TLS (`SMTP_SECURE`), and that user/pass are both set
3. Confirm `SMTP_FROM` and `WEB_APP_URL`
4. Remember: compose actions do not confirm delivery

## Export downloads fail

- Ensure you are signed in and a member of the organization
- Confirm analytics schema is applied
- Try a shorter range if the dataset is huge (exports truncate at 5000 rows)

## Next.js build conflicts

Stop `next dev` before `next build` on the same app directory.
