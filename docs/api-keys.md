# API key management

## Lifecycle

1. Create a key in a project (dashboard or API).
2. Copy the **raw key once** — it is never stored or returned again.
3. RateGuard stores a cryptographic hash plus a short `keyPrefix` for display.
4. Revoke keys when compromised or unused.

## Usage

Send the raw key on every gateway request:

```http
X-API-Key: rg_live_…
```

Missing, invalid, revoked, or expired keys are rejected before rate limiting or proxying.

## Tips

- Prefer separate keys per client or environment.
- Name keys clearly in the dashboard for analytics “top keys” charts.
- Revoking a key is immediate for subsequent requests.
