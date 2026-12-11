# Production migration runbook (through Phase 10.10.1)

This runbook covers deploying Prisma migrations through
`20261211100000_pending_invitation_normalized_email`.

**Development workflow status:** that migration has **not** been applied to
Production or the shared `rateguard_lite` developer database by RateGuard Lite
engineering automation. Apply only with explicit operator approval against a
chosen target database.

## 1. Backup

1. Escrow `ENCRYPTION_KEY` if webhooks or Upstream Bearer tokens are stored.
2. Take a logical PostgreSQL backup of the target database before migrate.

Example (Compose service names may differ):

```bash
docker exec -t rateguard-postgres pg_dump -U rateguard YOUR_DB_NAME > backup-pre-11100000.sql
```

## 2. Read-only duplicate preflight

Run **before** `prisma migrate deploy`. This query matches the migration index
expression exactly: `lower(btrim("email"))` for `PENDING` rows only.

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

- **Zero rows:** safe to proceed.
- **One or more rows:** do **not** deploy yet.

## 3. Operator action when duplicates exist

The migration fails closed with `RG-2026-13` and does **not** delete, merge, or
rewrite invitation rows. Operators must resolve each duplicate group
deliberately (for example revoke extras, then re-check the preflight) before
retrying deploy.

## 4. Migration execution order

1. Ship the application revision that includes the migration files.
2. Run migrations once as an explicit step (prefer this over migrate-on-start):

```bash
npm run prisma:deploy
```

Prisma applies pending files in filename order. Relevant recent chain:

1. `20261211030000_unique_default_policy_and_pending_invitation`
2. `20261211040000_upstream_auth`
3. `20261211050000_upstream_health`
4. `20261211060000_webhook_delivery_attempts`
5. `20261211100000_pending_invitation_normalized_email`

## 5. Post-migration verification

Confirm the normalized pending-invite index exists:

```sql
SELECT indexname, indexdef
FROM pg_indexes
WHERE indexname = 'OrganizationInvitation_one_pending_per_org_email_norm_uidx';
```

Confirm the migration row is recorded:

```sql
SELECT migration_name, finished_at
FROM "_prisma_migrations"
WHERE migration_name = '20261211100000_pending_invitation_normalized_email';
```

Re-run the preflight query; it must still return zero rows.

## 6. Recovery considerations

- If deploy fails with `RG-2026-13`, the index was not created. Fix data, then
  retry `prisma migrate deploy`. Do not mark the migration as applied manually
  unless you have restored a known-good state and understand Prisma migrate
  resolve semantics.
- If you must roll back the application binary, the additive index can remain;
  it only tightens PENDING uniqueness.
- Restore from the pre-migrate backup only if the operator deliberately chooses
  a full database restore; stop writers before restore.
