# Monitoring & analytics

## Where to look

1. Open **Monitoring & Analytics** in the web app.
2. Choose a project.
3. Select a range: **24h**, **7d**, or **30d**.

The UI loads overview totals, timeseries, latency percentiles, latency trends, endpoint aggregates, status distribution, error breakdown, top keys, top upstreams, utilization, and a paginated recent-activity table.

## API surface

Base path (JWT + organization role **OWNER or ADMIN** required; MEMBER/BILLING denied):

```text
GET /v1/organizations/:orgId/projects/:projectId/analytics/…
```

Endpoints include `overview`, `timeseries`, `latency`, `latency-trend`, `endpoints`, `status-codes`, `errors`, `top-keys`, `top-upstreams`, `utilization`, `activity`, and `export`.

Query parameters:

- `range=24h|7d|30d` (default `24h`)
- optional `from` / `to` ISO timestamps (API-supported; the current UI uses presets only)
- `page` / `pageSize` on `activity` and `endpoints` (`pageSize` capped at 100)

### Latency

`GET …/latency` returns average, p50, p95, p99, min, and max latency in milliseconds using PostgreSQL `percentile_cont` over non-null `latencyMs` values.

`GET …/latency-trend` returns the same percentile family per time bucket (bucket size follows the existing timeseries rules).

### Endpoints

`GET …/endpoints` aggregates `GatewayRequestEvent` by `method` + `path` for the selected project and range, including totals, success/failure/rate-limited counts, average latency, and p95 latency. Set `sortBy=requests|failures|p95` to rank by request count (default), failed request count, or p95 latency across the entire selected range before pagination. Missing p95 values sort last; a measured zero is valid. The response includes `mostRequestedEndpoint` independently of the selected sort and page. An out-of-range page returns empty `items` but retains the total and traffic leader; a range with no data returns a null leader. Rankings can shift between page requests as new traffic arrives.

### Upstream errors and gateway latency

Monitoring → Upstreams lists the busiest upstreams in the selected window,
with both request volume and events classified as upstream errors. Gateway
rejections, such as local rate limiting, are not counted as upstream errors.
P95 is the 95th percentile of recorded **gateway latency** for successful and
upstream-error events. It is not a live health check or an upstream-only
timing measurement. If there are no eligible timings, the dashboard shows
“Not available” rather than zero.

Requests with an upstream ID stay together when its slug changes. Older events
with no ID are grouped by their recorded slug. Events with neither an ID nor a
slug appear as unattributed.

## Data source

Events come from `GatewayRequestEvent` rows written best-effort on the gateway path. Paths are stored without query strings. Raw keys and bodies are never persisted.

If the analytics migration is missing, analytics routes return **503**.

## Rate Limit & Quota Center

Dashboard route: **`/monitoring/quota`**.

This page shows **live Redis counter snapshots** for API keys in the selected project, plus a separate historical panel of **gateway rate-limit rejection** trends. It does **not** invent historical quota fill charts, remaining-quota history, or quota notifications.

### What is live vs historical

| Surface | Source | Meaning |
|---------|--------|---------|
| Live usage / quota bars | Redis `peek` counters for the current fixed window | How much of each configured window is used **right now** |
| Historical rejection charts | `GatewayRequestEvent` analytics (`rateLimited` ÷ requests) | How often the gateway returned rate-limit denials over the selected range |

Rejection rate is **not** quota fill percentage. Historical events do not store remaining quota or reset history.

### Project usage overview API

```http
GET /v1/organizations/:orgId/projects/:projectId/usage/overview?page=1&pageSize=20
Authorization: Bearer <session>
```

- **Auth:** JWT required.
- **Roles:** organization **OWNER** or **ADMIN** only (MEMBER denied).
- **Pagination:** `page` ≥ 1; `pageSize` ≥ 1 and capped at **50** (default **20**). Invalid values return **400**.
- **Key identifiers:** responses expose `keyPrefix` (short display prefix) and key `name` / id — never the raw API key or `keyHash`.
- **Redis unavailable:** `redisAvailable: false`, `summary.summaryScope: "unavailable"`, empty `items`, and approaching/critical/exceeded counts are **0**. The API does not invent zeros as live usage.
- **Redis available:** peeks ACTIVE keys on the current page (concurrency-limited). Summary approaching/critical/exceeded counts and optional `totalConfiguredQuota` apply to **this page only** (`summaryScope: "page"`). Quotas are summed only when every peeked quota window on the page shares the same period.
- **Advanced schema:** `advancedSchemaReady` reflects whether Phase 7 advanced rate-limit columns are present. Burst/quota/extra/rule windows require that schema; without it the UI hides advanced window types.
- **Revoked keys:** listed without live window peeks.

### Per-API-key usage API

```http
GET /v1/api-keys/:id/usage
Authorization: Bearer <session>
```

- **Auth:** JWT required.
- **Access:** any organization member who can access the key (OWNER / ADMIN / MEMBER); not restricted to OWNER/ADMIN.
- **Response (200):** policy source, short/long limits, current short/long used/remaining, and a `windows[]` array (`id`, `limit`, `used`, `remaining`, `windowSeconds`, `resetSeconds`). Includes `keyPrefix`, `advancedSchemaReady`, and `redisAvailable: true` after a successful Redis health check and peek.
- **Redis unavailable:** returns **503** (same contract as Redis peek). The handler does not invent zero used/remaining counters.
- **Raw secrets:** never returned.

Dashboard detail route: **`/monitoring/quota/keys/[apiKeyId]`** (also linked from project API key management).

### UTC epoch-floor reset semantics

Redis counters use **fixed windows** keyed by an epoch-floor bucket:

```text
bucket = floor(nowSeconds / windowSeconds)
```

`resetSeconds` is the time remaining until the end of the current bucket (`(bucket + 1) * windowSeconds - nowSeconds`). Peek and consume share the same Redis key construction so dashboard snapshots match enforcement. Dual short/long-only policies use legacy `rl:s:` / `rl:l:` prefixes; any additional window uses the multi-window `rl:w:` namespace for **all** windows in that policy.

### Unsupported (intentionally)

- Historical quota-fill charts or remaining-quota time series
- Quota notification / alerting products
- Invented metrics when Redis or analytics data is missing
