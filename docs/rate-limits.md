# Rate-limit policies (Phase 7)

## Algorithm

RateGuard Lite uses **atomic fixed-window** limiters in Redis (Lua).

### Core dual window (always)

- **Short window** — typically per-second/minute spike control (`shortLimit` / `shortWindowSeconds`)
- **Long window** — typically hourly/daily sustained cap (`longLimit` / `longWindowSeconds`)

Both windows are enforced together (**AND**). A request is denied if **any** window is exceeded. Denied requests **do not** increment counters.

Buckets are **UTC epoch-floor** (`floor(now / windowSeconds)`), not calendar labels. Keys expire shortly after the window ends to prevent unbounded Redis growth.

### Extra windows (Phase 7)

Policies may define up to **8** additional windows via `extraWindows`:

```json
[{ "name": "per_hour", "limit": 5000, "windowSeconds": 3600 }]
```

All extra windows are AND-enforced with short/long.

### Burst protection (Phase 7)

Optional **burst fixed-window** on the policy:

- `burstLimit` + `burstWindowSeconds` (often `1` second)

This is a short fixed window (not a classic token bucket). Trade-off: simpler and atomic with the same Lua path; less smooth than token-bucket refill mid-window.

### Quotas (Phase 7)

Optional **quota** fields are conceptually separate from short/long rate windows:

- `quotaLimit` + `quotaPeriodSeconds` (e.g. `2592000` ≈ 30 days)

Implemented as another fixed window with the same atomic semantics and UTC epoch-floor resets. Prefer dedicated quota fields over overloading `longLimit` when you need both a daily rate and a monthly budget.

### Granular rules (Phase 7)

Project rules (`RateLimitRule`) add more windows:

| Scope | Counter subject |
|-------|-----------------|
| `API_KEY` | The calling API key |
| `USER` | Key owner `userId` |
| `CLIENT_IP` | Express `req.ip` (enable `TRUST_PROXY=true` **and** `TRUSTED_PROXIES=<proxy CIDRs>` behind a trusted reverse proxy) |
| `ENDPOINT` | Method + **proxied** path prefix |

**Matching:** optional `matchMethod` and **segment-aware** `matchPathPrefix`:

| Prefix | Matches | Does not match |
|--------|---------|----------------|
| `/users` | `/users`, `/users/123` | `/users-admin` |
| `/api` | `/api`, `/api/v2` | `/apiv2` |
| `/` | all paths | — |

Trailing slashes on the prefix or path (except root) are ignored for comparison.

**ENDPOINT path semantics (Gateway):** rules match the client path forwarded to the upstream — **excluding** `/v1/gateway` and the upstream slug. The same canonical path is used for rate-limit enforcement, analytics, and upstream joining.

| Incoming gateway URL | Canonical path for `matchPathPrefix` |
|----------------------|--------------------------------------|
| `/v1/gateway/{slug}` | `/` |
| `/v1/gateway/{slug}/users/123` | `/users/123` |

Paths containing `.` / `..` segments (including single-decoded `%2e` / `%2e%2e` forms) are **rejected with 400** so matching cannot diverge from URL resolution. Encoded slashes (`%2F`) are preserved (no double-decode).

Example: configure `matchPathPrefix=/users` to cover `/users` and `/users/123`. Do **not** put `/v1/gateway/...` in the prefix. Query strings are ignored. Non-gateway API-key routes continue to use their normal request path.

**Policy Studio simulation** expects the **proxied** path (e.g. `/users/123`), not the internal Gateway URL (`/v1/gateway/{slug}/users/123`). Simulation uses the same segment-aware matcher as enforcement.

**Precedence:** rules are ordered by `priority` (ascending) for evaluation order; **all matching rules are still AND-enforced** with policy windows (no bypass by alternate paths that still match a rule).
**Policy binding:** if `policyId` is set, the rule applies only when that policy is the active resolved policy for the key; `policyId=null` applies for any policy in the project.

IP rules are **skipped** when no reliable client IP is available (avoids a shared spoofable bucket).

## Configuration

### Policies API

`POST/PATCH /v1/organizations/:orgId/projects/:projectId/policies`

Core fields: `shortLimit`, `shortWindowSeconds`, `longLimit`, `longWindowSeconds`.
Phase 7 optional: `extraWindows`, `burstLimit`, `burstWindowSeconds`, `quotaLimit`, `quotaPeriodSeconds`.

**Dashboard:** the project **Advanced Policy Studio** (`/organizations/:orgId/projects/:projectId/policies`) supports core + advanced fields, granular rules, client-side preview, and a Redis-free simulation (`POST .../policies/simulate`).
**API** remains available for automation; simulation never increments Redis or persists drafts.

### Rules API

`/v1/organizations/:orgId/projects/:projectId/rate-limit-rules`

- `POST` — OWNER/ADMIN
- `GET` — OWNER/ADMIN/MEMBER
- `DELETE :ruleId` — OWNER/ADMIN

Requires the Phase 7 schema (see [Migration](#migration) below).

## Response headers

On gateway / protected routes:

| Header | Meaning |
|--------|---------|
| `X-RateLimit-Limit-Minute` / `Remaining-Minute` | Short window (legacy name) |
| `X-RateLimit-Limit-Day` / `Remaining-Day` | Long window (legacy name) |
| `X-RateLimit-Window-*-Seconds` | Configured window lengths |
| `X-RateLimit-Policy-Id` | Resolved policy id when present |
| `RateLimit-Limit` | Primary (tightest) limit |
| `RateLimit-Remaining` | Remaining for primary window |
| `RateLimit-Reset` | Seconds until primary window resets |
| `RateLimit-Policy` | Compact window summary (no Redis keys) |
| `Retry-After` | Present on 429 |

429 body includes `deniedBy`, optional `deniedWindowId`, `policyId`, `source`.

## Redis operations

- Dual-window path uses the original `FIXED_WINDOW_LUA` script (historical key prefixes `rl:s:` / `rl:l:`).
- Multi-window path uses `MULTI_WINDOW_LUA` (`rl:w:` keys) when burst/extra/quota/rules expand the set.
- **Production:** Redis outages on API-key limiting → **503 fail-closed**.
- **Development/test:** fail-open with a warning (same spirit as auth rate limiting).

## Security

- Do not trust `X-Forwarded-For` unless `TRUST_PROXY=true` with an explicit `TRUSTED_PROXIES` allowlist for the edge.
- Limits are server-side only; clients cannot opt out.
- Headers never expose Redis keys or secrets.
- Organization/project isolation is preserved via key → project → policy/rule scoping.

## Migration

Phase 7 ships as an **additive** Prisma migration included in this repository:

```text
apps/api/prisma/migrations/20260322070000_advanced_rate_limiting
```

It adds optional policy columns (`extraWindows`, burst, quota) and the `RateLimitRule` table. It does not rewrite historical migrations.

### Fresh installations

Apply **all** shipped migrations with the documented deploy command from the monorepo root:

```bash
npm run prisma:generate
npm run prisma:deploy
```

That includes `20260322070000_advanced_rate_limiting` after earlier phases. No separate “special approval” step is required for a new empty database beyond following normal install docs.

### Existing databases (including production)

1. Backup PostgreSQL (and escrow `ENCRYPTION_KEY` if webhooks are in use).
2. Review the migration SQL under `apps/api/prisma/migrations/20260322070000_advanced_rate_limiting/`.
3. Apply during a controlled window:

```bash
npm run prisma:deploy
```

4. Verify advanced fields / rules APIs, then roll the application revision if needed.

Until this migration is applied on a given database, the API continues dual-window / legacy enforcement and rejects advanced field writes that require the new schema. Cloning the repo alone does not apply migrations; operators must run `npm run prisma:deploy` (after backup/review on existing databases). See [database.md](database.md) for backup/restore and production deploy order.
