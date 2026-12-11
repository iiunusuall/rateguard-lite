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

1. Backup PostgreSQL (and escrow `ENCRYPTION_KEY` if webhooks or Upstream Bearer tokens are stored).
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

Stop writers (API) before destructive restores. Verify `_prisma_migrations` after restore. If you restore a database that contains encrypted webhook secrets or Upstream Bearer tokens, you must restore the matching `ENCRYPTION_KEY`.

## Gateway migrations (Phase 10.5)

Apply in filename order with `npm run prisma:deploy` (Prisma records each migration; do not run them out of band):

1. `20261211040000_upstream_auth` — additive `UpstreamAuthMethod` plus encrypted Bearer columns. No plaintext credentials.
2. `20261211050000_upstream_health` — additive health status columns. Existing upstreams start as `UNKNOWN`.

Fresh databases apply every migration in `apps/api/prisma/migrations/`, including these two after `20261211030000_unique_default_policy_and_pending_invitation`. Upgrades of an existing database that already has earlier migrations apply only the pending files. Do not rewrite those SQL files after they have been applied.

## Webhook delivery history

`20261211060000_webhook_delivery_attempts` adds `WebhookDeliveryAttempt` (additive). It does not rewrite webhook secrets or delivery behavior stored before the migration. Rows older than `WEBHOOK_DELIVERY_RETENTION_DAYS` (default 30) are pruned opportunistically.

## Pending invitation normalized-email uniqueness (Phase 10.10.1)

Migration `20261211100000_pending_invitation_normalized_email` is **additive**. It keeps the earlier exact-email partial unique index from `20261211030000_unique_default_policy_and_pending_invitation` and adds:

```sql
CREATE UNIQUE INDEX "OrganizationInvitation_one_pending_per_org_email_norm_uidx"
ON "OrganizationInvitation" ("organizationId", (lower(btrim("email"))))
WHERE "status" = 'PENDING';
```

Normalization expression used by the index and by the migration preflight:

`lower(btrim("email"))`

### Read-only preflight (run before deploy)

Identifies PENDING invitation groups that would collide under the same organization and normalized email (for example `Admin@X.com` and `admin@x.com`). It does **not** modify data.

```sql
SELECT
  "organizationId",
  lower(btrim("email")) AS normalized_email,
  COUNT(*) AS pending_count,
  string_agg("id", ', ' ORDER BY "createdAt", "id") AS invitation_ids,
  string_agg("email", ', ' ORDER BY "createdAt", "id") AS stored_emails
FROM "OrganizationInvitation"
WHERE "status" = 'PENDING'
GROUP BY "organizationId", lower(btrim("email"))
HAVING COUNT(*) > 1
ORDER BY "organizationId", normalized_email;
```

### Why migrate can fail

If any duplicate groups exist, the migration's `DO` block raises `RG-2026-13 migration blocked…` and **does not** create the index. It never deletes, merges, or rewrites invitation rows. Operators must resolve each duplicate group deliberately (for example revoke extras, then retry `prisma migrate deploy`).

### Production status

This migration has **not** been applied to Production by the development workflow. Apply only with an explicit operator-approved deploy to a chosen database after the preflight query returns zero rows.

See the full operator checklist in [production-migrations.md](production-migrations.md).

## Analytics retention

`ANALYTICS_RETENTION_DAYS` (default 90) controls opportunistic pruning of `GatewayRequestEvent` rows. Exports older than retention will naturally appear empty.
