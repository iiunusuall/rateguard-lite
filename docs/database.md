# Database migrations, backup & restore

## Tooling

Prisma **7** is pinned via `npx prisma@7` in API scripts. Avoid unpinned Prisma 8 RC CLIs.

```bash
npm run prisma:generate
npm run prisma:deploy
```

`prisma:migrate` (`migrate dev`) is for creating new migrations during development.

## Safety rules

- Do **not** reset production or shared developer databases.
- Do **not** rewrite historical migration files after they have been applied elsewhere.
- Prefer additive migrations.
- Apply new migrations only with explicit operator approval in sensitive environments.

## Recommended production deploy order

1. Backup PostgreSQL (and escrow `ENCRYPTION_KEY` if webhooks are used).
2. Ship the new application revision (image or build artifact).
3. Run migrations **once** as an explicit step:

```bash
npm run prisma:deploy
```

Or against Compose networking (example one-off):

```bash
docker compose run --rm --no-deps \
  -e PRISMA_MIGRATE_ON_START=false \
  api sh -c "npx prisma@7 migrate deploy"
```

(Ensure `DATABASE_URL` / `API_DATABASE_URL` points at the target database.)

4. Start or roll the API with `PRISMA_MIGRATE_ON_START` left **`false`** (Compose default).

### Optional migrate-on-start

Set `PRISMA_MIGRATE_ON_START=true` only for simple single-node setups where you accept migrate-on-boot. Prefer the explicit step above for production.

## Backup (PostgreSQL)

Example logical backup of the Compose database (adjust user/db to match `.env`):

```bash
docker exec -t rateguard-postgres pg_dump -U rateguard rateguard_lite > backup.sql
```

PowerShell:

```powershell
docker exec -t rateguard-postgres pg_dump -U rateguard rateguard_lite | Set-Content -Encoding utf8 backup.sql
```

## Restore

```bash
Get-Content backup.sql | docker exec -i rateguard-postgres psql -U rateguard -d rateguard_lite
```

Or:

```bash
docker exec -i rateguard-postgres psql -U rateguard -d rateguard_lite < backup.sql
```

Stop writers (API) before destructive restores. Verify `_prisma_migrations` after restore. If you restore a database that contains encrypted webhook secrets, you must restore the matching `ENCRYPTION_KEY`.

## Analytics retention

`ANALYTICS_RETENTION_DAYS` (default 90) controls opportunistic pruning of `GatewayRequestEvent` rows. Exports older than retention will naturally appear empty.
