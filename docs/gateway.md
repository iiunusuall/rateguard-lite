# API Gateway usage

## Configure an upstream

Authenticated dashboard or API:

```http
POST /v1/organizations/{orgId}/projects/{projectId}/upstreams
Authorization: Bearer <session>
Content-Type: application/json

{
  "name": "Payments API",
  "slug": "payments",
  "baseUrl": "https://api.example.com",
  "connectTimeoutMs": 10000
}
```

Upstream must be `ACTIVE` to receive traffic.

## Call the gateway

```http
POST /v1/gateway/payments/v1/charges
X-API-Key: rg_live_…
Content-Type: application/json

{"amount": 1000}
```

Path after the slug is forwarded to the upstream base URL.

## Behavior

1. Validate API key
2. Enforce rate-limit policy (`ENDPOINT` rules use the **proxied path** after `/{slug}`, e.g. `/users/123` — not `/v1/gateway/{slug}/users/123`). Ambiguous dot-segment paths are rejected before enforcement or forwarding.
3. Resolve upstream by slug within the key’s project
4. Forward method, path, query, and body (same canonical path as step 2)
5. Return upstream status/body (filtered headers)

See [rate-limits.md](./rate-limits.md) for ENDPOINT `matchPathPrefix` semantics (segment-aware prefixes).

## Security constraints

- Private / loopback / reserved destinations are blocked (SSRF). DNS is resolved on every outbound request; **all** A/AAAA records must be allowed or the request fails.
- Connections are **IP-pinned** to the validated addresses. The original hostname is kept for TLS SNI, certificate checks, and `Host`. Redirects are not followed.
- `GATEWAY_ALLOW_LOOPBACK=true` is for local automated tests only and **cannot be set in production**.
- Upstream response bodies are capped by `GATEWAY_MAX_BODY_BYTES`.
- Hop-by-hop headers, cookies, `X-API-Key`, and inbound `Authorization` are not forwarded.
- Optional Upstream Bearer tokens are encrypted at rest (`ENCRYPTION_KEY`, same secret-box as webhooks), decrypted only in the gateway forward path, and applied as configured `Authorization`. Caller `Authorization` cannot override them. API responses expose only `authMethod`, `authConfigured`, and a last-4 hint — never plaintext or ciphertext.
- On-demand Upstream health checks (`POST .../upstreams/:id/health-check`) reuse the same SSRF DNS pinning and pinned HTTP stack. Health starts as `UNKNOWN` until the first probe; secrets are never returned in diagnostics.
- Bounded resilience (in-process, per Upstream): GET/HEAD/OPTIONS may retry transport failures and HTTP 502/503/504 with exponential backoff + jitter (max 3 attempts / ~2s). POST/PUT/PATCH/DELETE are never retried. A per-Upstream circuit breaker (`CLOSED` / `OPEN` / `HALF_OPEN`) fail-fasts with 503 when open so one bad Upstream cannot stall others.
  - Circuit state is **process-local** (in-memory). Multiple API instances do **not** share circuit state.
  - Multi-replica / shared-store coordination is **not** a supported requirement of the current architecture. Each API process maintains its own breaker map; adding Redis (or similar) coordination would be a deliberate design change, not a silent fix.
  - `HALF_OPEN` does **not** guarantee single-probe serialization: when the breaker leaves `OPEN`, multiple concurrent requests in that process may reach the Upstream during recovery. This is an accepted limitation of the current single-process implementation.
- Client IP for `CLIENT_IP` rules uses Express `req.ip`. Enable `TRUST_PROXY=true` only with `TRUSTED_PROXIES` allowlisting the edge proxy; otherwise forwarded headers are ignored.

Non-production Swagger UI: `http://localhost:3000/docs`.
