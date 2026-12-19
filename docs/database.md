# Database migrations, backup & restore

## Tooling

Prisma **7** is pinned via `npx prisma@7` in host API scripts. Avoid unpinned Prisma 8 RC CLIs. The production API image installs the Prisma CLI locally; in-container migrate uses `npx --no-install prisma migrate deploy` and does not download the CLI at startup.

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
  api sh -c "npx --no-install prisma migrate deploy"
```

(Ensure `DATABASE_URL` / `API_DATABASE_URL` points at the target database.)

4. Start or roll the API with `PRISMA_MIGRATE_ON_START` left **`false`** (Compose default).

### Optional migrate-on-start

Set `PRISMA_MIGRATE_ON_START=true` only for simple single-node setups where you accept migrate-on-boot. Prefer the explicit step above for production.

## Backup and restore

Operator commands (same on Linux, macOS, and Windows; Node.js runs them, Docker runs `pg_dump` / `pg_restore` inside the Postgres container):

```bash
npm run db:backup
npm run db:restore -- --file backups/rateguard-YYYYMMDDTHHMMSSZ.dump --dry-run
npm run db:restore -- --file backups/rateguard-YYYYMMDDTHHMMSSZ.dump --confirm YOUR_DB
```

The tools read `POSTGRES_DB`, `POSTGRES_USER`, and the database name inside `DATABASE_URL` from the environment or the root `.env`. They never print passwords, connection URLs, or `PGPASSWORD`. An explicit `--database` selects the target. If `--database` is omitted and `POSTGRES_DB` disagrees with the database name in `DATABASE_URL`, the command stops.

### Prerequisites

- Docker, with the Compose Postgres container running (`rateguard-postgres` by default, override with `--container` or `POSTGRES_CONTAINER`).
- The container image must include `pg_dump` and `pg_restore` (the `postgres:16-alpine` Compose image does).
- The database role must be able to connect over the container's local socket without a password on the command line (`--no-password`). Do not pass the database password into these scripts.
- Enough disk space for a custom-format dump. Backup files are written under `backups/` unless `--dir` or `RATEGUARD_BACKUP_DIR` is set.

### Create a backup

```bash
npm run db:backup
```

What it does:

1. Runs `pg_dump -Fc` (custom format) inside the container. Output is not a SQL text file and is not passed through a TTY. Each attempt uses its own file inside the container.
2. Publishes the dump and checksum with an exclusive hard link. An existing file is not overwritten. A second backup that uses the same timestamp stops and does not delete the published files.
3. Checks the copy is non-empty, starts with the PostgreSQL custom-format header, and that `pg_restore --list` can read it.
4. Writes `backups/rateguard-YYYYMMDDTHHMMSSZ.dump` and a sibling `.sha256` file.
5. On Linux and macOS, restricts the dump and checksum to mode `0600` and the directory to `0700`. Windows stores the files without POSIX modes.
6. Exits non-zero on any failure and removes only the partial files created by that attempt. A final dump is removed only when that same attempt published it and a later step in that attempt failed. Nothing is printed that includes the database password.

Optional flags: `--database`, `--user`, `--container`, `--dir`, `--retain`.

### Verify a backup

Verification is part of `db:backup`. To check an existing file without restoring:

```bash
npm run db:restore -- --file backups/rateguard-YYYYMMDDTHHMMSSZ.dump --dry-run
```

Dry-run checks the checksum and archive listing, prints the target database, and does not write data.

### Retention

`RATEGUARD_BACKUP_RETAIN` (default **14**, or `--retain`) is how many newest **verified** `rateguard-*.dump` files to keep. Retention runs only after the new backup has been verified.

- The count must be an integer **≥ 1**. The tool will not delete the only valid backup.
- Only regular files in the configured backup directory whose names match `rateguard-YYYYMMDDTHHMMSSZ.dump` and whose checksum matches are eligible.
- Symlinks are not followed and are not deleted. A symlink inside the backup directory that points at another dump in that directory cannot cause retention to delete the target, and it does not count as a newer backup.
- Files that fail verification, other filenames, and any path that resolves outside the backup directory are left untouched.

### Trust boundary

Restore only archives produced by this tool, or other dumps you created and trust. There is no allowlist of object types. `pg_restore` applies the archive as the configured database role (`--user`, default the Compose `POSTGRES_USER`). In the default Compose setup that role is a superuser. `--no-owner` and `--no-acl` skip ownership and grants from the archive. They do not make an untrusted archive safe.

The `.sha256` sidecar detects corruption and truncation. It does not authenticate who created the backup. A file with a matching sidecar is treated as intact, not as a trusted origin.

### Restore

**Destructive.** Stop API writers first. The tool never runs `DROP DATABASE` or `CREATE DATABASE`. Each restore uses its own list file and its own copy of the dump inside the container, and cleanup removes only those paths.

1. Create or choose the target database yourself. Restoring into a database that already has application objects requires `--replace-objects` (passes `pg_restore --clean --if-exists` for objects in the archive). Without that flag, `pg_restore` stops on conflicts and leaves existing objects in place.
2. Confirm the printed target database name. `--confirm` must be exactly that name.
3. Restore the matching `ENCRYPTION_KEY` with the dump if webhooks or Upstream Bearer tokens are stored. A database restore does not restore that key.
4. After restore, confirm `_prisma_migrations` and start the API only when the schema matches the running build.

```bash
npm run db:restore -- --file backups/rateguard-YYYYMMDDTHHMMSSZ.dump --dry-run
npm run db:restore -- --file backups/rateguard-YYYYMMDDTHHMMSSZ.dump --confirm rateguard_lite
npm run db:restore -- --file backups/rateguard-YYYYMMDDTHHMMSSZ.dump --confirm rateguard_lite --replace-objects
```

The restore command checks the dump header and SHA-256 sidecar **before** it copies the file into the container. A missing checksum, a checksum mismatch, or a file that is not a `rateguard-*.dump` custom archive is rejected. Exit code is non-zero on failure.

### If backup or restore fails

- A failed backup does not replace or delete a dump published by another attempt, including another attempt with the same timestamp. It does not run retention.
- If a confirmed restore with `--replace-objects` fails partway, objects in the target database may already have been dropped. Restore the same verified dump again, or restore into a new empty database you create yourself.
- Without `--replace-objects`, a failed restore does not drop existing objects. Fix the target (empty database, or re-run with `--replace-objects` only when you intend to replace them) and retry.
- Do not mark Prisma migrations applied by hand to paper over a failed restore. See [production-migrations.md](production-migrations.md).

## Redis persistence expectations

Redis holds **ephemeral fixed-window rate-limit counters** (TTL keys). Compose mounts `redis_data` at `/data` and Redis defaults to RDB snapshots (`appendonly` is off). That volume is useful for container restarts, but:

- Counters expire with their windows; a Redis wipe only resets live usage snapshots until the next window.
- PostgreSQL is the system of record for users, keys, policies, analytics events, and encrypted secrets.
- Backups for disaster recovery must prioritize PostgreSQL (and escrowed `ENCRYPTION_KEY`). Do not treat a Redis dump as sufficient to restore RateGuard Lite.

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
