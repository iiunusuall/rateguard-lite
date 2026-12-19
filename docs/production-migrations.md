# Production deployment runbook (through Phase 10.10.1)

This runbook covers operator-controlled deployment of RateGuard Lite through
Prisma migration `20261211100000_pending_invitation_normalized_email`.

**Development workflow status:** that migration has **not** been applied to
Production or the shared `rateguard_lite` developer database by RateGuard Lite
engineering automation. Apply only with explicit operator approval against a
chosen target database.

Commands below use Compose-oriented examples where helpful. Adjust hostnames,
container names, and process managers to match your environment. This document
does not assume a specific cloud provider.

Distinguish **required** steps from **optional features** before cutover.

---

## Required vs optional

| Area | Required for production cutover | Optional / feature-gated |
|------|----------------------------------|---------------------------|
| PostgreSQL backup before migrate | Yes | — |
| Read-only invitation duplicate preflight | Yes (before tip migration) | — |
| Discrete `prisma migrate deploy` | Yes | Migrate-on-start (`PRISMA_MIGRATE_ON_START=true`) only for simple single-node acceptance |
| `JWT_SECRET`, `DATABASE_URL`, `REDIS_URL`, `CORS_ORIGIN`, `WEB_APP_URL` | Yes | Compose also requires `POSTGRES_PASSWORD` and `REDIS_PASSWORD` |
| Web browser API base (`NEXT_PUBLIC_API_URL` or same-origin `/v1`) | Yes (choose one topology) | Split-host absolute URL **or** reverse-proxy same-origin |
| `ENCRYPTION_KEY` | Required before storing webhook secrets or Upstream Bearer tokens | Not required if those features stay unused |
| `TRUST_PROXY` + `TRUSTED_PROXIES` | Required when the API sits behind a reverse proxy and you need true client IPs | Leave unset to use TCP peer address only |
| SMTP (`SMTP_*`) | Required for production password-reset email delivery | Invitations still work via copy-link without SMTP |
| Webhook delivery / Upstream Bearer | Feature choice | Need matching migrations + `ENCRYPTION_KEY` |

Authoritative variable notes: [environment.md](environment.md). Security expectations: [security.md](security.md).

---

## 1. Pre-deployment backup (required)

1. Stop or quiesce writers only if your restore procedure requires it; for a
   normal forward migrate, take a hot logical backup first.
2. Escrow `ENCRYPTION_KEY` if webhooks or Upstream Bearer tokens are already
   stored (or will be after this deploy). Loss of the key makes those secrets
   unrecoverable even if the database backup is intact.
3. Take a logical PostgreSQL backup of the **target** database.

Example (Compose service names may differ):

```bash
npm run db:backup
```

The dump is a PostgreSQL custom-format file plus a SHA-256 sidecar under `backups/`. See [database.md](database.md) for verification, retention, and the confirmed restore command. Do not restore by piping SQL into the live database.

Store the dump and the escrowed key material outside the application host.
Do not print secret values into tickets or chat logs.

---

## 2. Read-only normalized invitation duplicate preflight (required)

Run **before** `prisma migrate deploy` when the tip migration is still pending.
This query matches the migration index expression exactly:
`lower(btrim("email"))` for `PENDING` rows only.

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

- **Zero rows:** safe to proceed with migrate.
- **One or more rows:** do **not** deploy the tip migration yet.

The same query is documented in [database.md](database.md).

---

## 3. Operator action when duplicates are found (required if preflight fails)

The migration fails closed with `RG-2026-13` and does **not** delete, merge, or
rewrite invitation rows. Operators must resolve each duplicate group
deliberately (for example revoke extras, then re-check the preflight) before
retrying deploy.

Do not mark the migration as applied manually unless you have restored a
known-good state and understand Prisma `migrate resolve` semantics.

---

## 4. Encryption-key generation, storage, and continuity (required when using encrypted features)

Generate a dedicated 32-byte key (base64 **or** 64-char hex). **Do not reuse
`JWT_SECRET`.**

```bash
# Example: 32 random bytes as standard base64 (operator-generated; store privately)
openssl rand -base64 32
```

Rules:

- Set `ENCRYPTION_KEY` in the API environment **before** creating webhooks or
  saving Upstream Bearer tokens.
- Startup rejects a non-empty key that is not exactly 32 bytes of key material.
- Escrow the same key with backups. Restoring a database that contains
  encrypted webhook secrets or Bearer tokens without the matching key leaves
  those secrets unusable.
- Rotating the key without a documented re-encrypt procedure will break
  decryption of existing ciphertext — treat continuity as part of backup
  ownership.

If you are not enabling webhooks or Upstream Bearer on this cutover, you may
leave `ENCRYPTION_KEY` unset; those write paths fail closed (503) until it is
configured.

---

## 5. Environment configuration checklist (required)

Confirm on the **target** API/web hosts (values themselves stay private):

**Always required**

- [ ] `NODE_ENV=production`
- [ ] `JWT_SECRET` ≥ 32 characters, unique to this environment
- [ ] `DATABASE_URL` points at the intended production database
- [ ] `REDIS_URL` reachable and includes Redis AUTH when Compose Redis is used (production rate limits fail closed on Redis outage)
- [ ] `REDIS_PASSWORD` set for Compose Redis
- [ ] `CORS_ORIGIN` explicit allowlist (never `*`)
- [ ] `WEB_APP_URL` trusted web origin for invite and password-reset links
- [ ] Web topology chosen: same-origin reverse proxy (leave `NEXT_PUBLIC_API_URL` unset) **or** split hosts (`NEXT_PUBLIC_API_URL` = API origin and `CORS_ORIGIN` = web origin)
- [ ] `GATEWAY_ALLOW_LOOPBACK` is **not** enabled
- [ ] `RATE_LIMIT_FAIL_OPEN` is **not** enabled

**Required when applicable**

- [ ] `TRUST_PROXY=true` **and** narrow `TRUSTED_PROXIES` if behind a reverse proxy
- [ ] `ENCRYPTION_KEY` set and escrowed if webhooks / Upstream Bearer will be used
- [ ] `SMTP_*` configured if production password-reset email delivery is required
- [ ] `PRISMA_MIGRATE_ON_START=false` (preferred; migrate as a discrete step)

See [environment.md](environment.md) and [security.md](security.md).

---

## 6. Migration as a discrete deployment step (required)

Prefer this order over migrate-on-boot:

1. Ship the application revision that includes the migration files (build
   artifact or image for API and web).
2. Run migrations **once** as an explicit step against the target database:

```bash
npm run prisma:deploy
```

Compose-oriented one-off example:

```bash
docker compose run --rm --no-deps \
  -e PRISMA_MIGRATE_ON_START=false \
  api sh -c "npx --no-install prisma migrate deploy"
```

3. Start or roll the API with `PRISMA_MIGRATE_ON_START` left **`false`**.

Prisma applies pending files in filename order. Relevant recent chain:

1. `20261211030000_unique_default_policy_and_pending_invitation`
2. `20261211040000_upstream_auth`
3. `20261211050000_upstream_health`
4. `20261211060000_webhook_delivery_attempts`
5. `20261211100000_pending_invitation_normalized_email`

Fresh installs that run a full `prisma migrate deploy` receive the entire chain,
including the tip migration. Existing databases apply only pending files.

### Post-migration verification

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

---

## 7. API and frontend rollout (required)

1. Deploy the API revision that matches the migrated schema.
2. Deploy the web revision for one of these self-hosted topologies:
   - **Same public origin (recommended):** TLS reverse proxy serves the Next.js
     UI and routes `/v1/*` to Nest. Leave `NEXT_PUBLIC_API_URL` unset so the
     browser uses relative `/v1/...` (cookie SameSite stays same-site).
   - **Split hosts:** set `NEXT_PUBLIC_API_URL` to the public API origin and set
     API `CORS_ORIGIN` / `WEB_APP_URL` to the web origin.
3. Prefer rolling or restart-based cutover with a process manager / Compose;
   this repository does not define a hosted blue/green pipeline.
4. Keep migrate-on-start off so a crash-looping API cannot repeatedly attempt
   migrate as a side effect of process restart.

Optional features (webhooks, Upstream Bearer, SMTP password reset) can be
enabled after the core API/web roll once their env vars and migrations are in
place.

---

## 8. PostgreSQL / Redis health verification (required)

| Dependency | Check |
|------------|--------|
| PostgreSQL | `pg_isready` (or equivalent) against the target instance |
| Redis | Authenticated ping, for example `redis-cli -a "$REDIS_PASSWORD" --no-auth-warning ping` |
| API readiness | `GET /v1/health/ready` — **200** only when Postgres and Redis both respond; **503** otherwise |
| API summary | `GET /v1/health` — may return **HTTP 200** with JSON `status: "degraded"` when a dependency is down |

Compose health wiring is described in [docker.md](docker.md). Use
`/v1/health/ready` for load balancers and container health checks. Do not treat
a listening process, or a 200 from `/v1/health`, as readiness.

Redis outage behavior in production: auth and gateway rate-limit paths fail
**closed** (503). That is intentional; do not enable `RATE_LIMIT_FAIL_OPEN`.

---

## 9. Login and Gateway smoke tests (required)

After health is green, exercise the live system (use non-production test
credentials where possible):

1. **Login** — register or sign in through the web app; confirm a session
   cookie is issued and a protected dashboard route loads.
2. **Gateway** — send an authenticated request through
   `/v1/gateway/:slug/...` against a known upstream/project; expect a normal
   upstream response or a deliberate policy deny, not a 5xx from misconfig.
3. **Optional:** create or update a webhook / Upstream Bearer only after
   `ENCRYPTION_KEY` is set; confirm the UI shows configured/last-4 hints, never
   raw secrets.

Webhook delivery after deploy remains best-effort; delivery history retention
is opportunistic. A successful configure/save does not by itself prove every
downstream endpoint received an event.

---

## 10. Rollback and recovery limitations (required reading)

| Scenario | Guidance |
|----------|----------|
| Tip migration blocked with `RG-2026-13` | Index was **not** created. Fix duplicates, re-run preflight, retry `prisma migrate deploy`. |
| Need to roll back the **application binary** | Additive indexes may remain; they only tighten PENDING uniqueness. Ship the previous API/web artifact; schema need not be torn down. |
| Need to undo **data** changes / failed cutover | Restore from the pre-migrate PostgreSQL backup. Stop writers before destructive restore. Verify `_prisma_migrations` after restore. |
| Encrypted secrets after restore | Restore the matching `ENCRYPTION_KEY` with the database. |
| Redis down during incident | Expect 503 on rate-limited paths until Redis recovers; do not weaken fail-closed settings. |
| Circuit breaker | Process-local only; not coordinated across multiple API replicas (documented product limitation). |
| Manual `migrate resolve` | Use only with a known-good state and operator understanding of Prisma semantics — not a substitute for fixing data or restoring a backup. |

---

## Related docs

- [database.md](database.md) — backup/restore examples and migration detail
- [installation.md](installation.md) — local quick start and optional feature notes
- [docker.md](docker.md) — Compose health checks and migrate-on-start default
- [environment.md](environment.md) — variable reference
- [security.md](security.md) — production security expectations
