# Monitoring & analytics

## Where to look

1. Open **Monitoring & Analytics** in the web app.
2. Choose a project.
3. Select a range: **24h**, **7d**, or **30d**.

The UI loads overview totals, timeseries, status distribution, error breakdown, top keys, top upstreams, utilization, and a paginated recent-activity table.

## API surface

Base path (JWT + organization role **OWNER or ADMIN** required; MEMBER/BILLING denied):

```text
GET /v1/organizations/:orgId/projects/:projectId/analytics/…
```

Endpoints include `overview`, `timeseries`, `status-codes`, `errors`, `top-keys`, `top-upstreams`, `utilization`, `activity`, and `export`.

Query parameters:

- `range=24h|7d|30d` (default `24h`)
- optional `from` / `to` ISO timestamps (API-supported; the current UI uses presets only)

## Data source

Events come from `GatewayRequestEvent` rows written best-effort on the gateway path. Paths are stored without query strings. Raw keys and bodies are never persisted.

If the analytics migration is missing, analytics routes return **503**.
