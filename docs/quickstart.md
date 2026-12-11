# Developer quick start

A signed-in owner or admin can follow the dashboard **Getting started** checklist. It reads live organization, project, upstream, and API key state. It does not store raw API keys or Bearer tokens in the browser.

## Gateway request

Clients call:

```text
GET {API}/v1/gateway/{upstreamSlug}/users/123
X-API-Key: <raw key shown once at creation>
```

`/users/123` is the **proxied** path. Do not put `/v1/gateway/...` in rate-limit `matchPathPrefix` or Policy Studio simulation.

Query strings are forwarded and ignored by path matching:

```text
GET {API}/v1/gateway/{upstreamSlug}/users/123?active=true
```

## Upstream Bearer

Owners and admins can save an Upstream Bearer token on the upstream form. RateGuard encrypts it with `ENCRYPTION_KEY` and sends `Authorization: Bearer …` upstream. The caller’s `Authorization` header does not override it. The API returns only `authMethod`, `authConfigured`, and a last-4 hint.

## Responses

Success: the upstream status and body are returned as-is (filtered headers).

Policy denial (429), not an outage:

```json
{
  "statusCode": 429,
  "error": "Too Many Requests",
  "message": "Rate limit exceeded",
  "deniedBy": "minute"
}
```

Redis rate-limit failure (503), fail-closed. This is recorded as analytics `GATEWAY_ERROR` with `rateLimited=false`, not as `RATE_LIMITED`:

```json
{
  "statusCode": 503,
  "error": "Service Unavailable",
  "message": "Rate limiting temporarily unavailable. Try again later."
}
```

After a successful call, owners and admins see the event under Monitoring → Activity. Members do not have that analytics view.
