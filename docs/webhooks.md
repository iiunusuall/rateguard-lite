# Project webhooks (Phase 5C)

Lightweight HTTPS notifications for important gateway events.

## Scope (MVP)

- One webhook configuration per project
- OWNER / ADMIN manage; MEMBER cannot
- Events: `RATE_LIMITED`, `UPSTREAM_ERROR`, `GATEWAY_ERROR`
- Best-effort delivery (never delays the gateway response)
- At most two HTTP attempts with a short delay. Transport failures, timeouts, 408, 429, and 5xx are retried. Other 4xx responses and safety rejections are not.
- HMAC-SHA256 signatures with timestamps

## Prerequisites

1. Apply migration `20260322060000_project_webhooks` (operator approval required).
2. Set `ENCRYPTION_KEY` — a **32-byte** secret as base64 or 64-char hex. **Do not reuse `JWT_SECRET`.**

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

## API

Base: `/v1/organizations/:orgId/projects/:projectId/webhooks`

| Method | Action |
|--------|--------|
| `GET /` | Get config (no raw secret) |
| `PUT /` | Create or replace config (returns `signingSecret` only on first create) |
| `PATCH /` | Update URL / events / enabled |
| `POST /rotate-secret` | Rotate secret (returns new secret once) |
| `POST /test` | Send a test notification |
| `GET /deliveries` | Recent delivery attempts (no secrets) |
| `DELETE /` | Remove configuration |

## Delivery history

Each HTTP attempt is one `WebhookDeliveryAttempt` row (`PENDING` while in flight, then `DELIVERED` or `FAILED`). A retry is a second row with `attemptNumber=2`, not a second copy of the same attempt.

| Outcome | When |
|---------|------|
| `SCHEDULED` | Retryable failure and another attempt will run |
| `EXHAUSTED` | Retryable failure on the last attempt |
| `NOT_RETRYABLE` | HTTPS required, SSRF rejection, invalid URL, oversized payload, or HTTP 4xx other than 408/429 |
| `NONE` | Delivered |

Retryable failures are transport errors, timeouts, HTTP 408/429, and HTTP 5xx. Permanent failures are not retried. At most two attempts.

History stores a short failure code, HTTP status, duration, and timestamps. It does **not** store the signing secret, request body, or receiver body.

Rows older than `WEBHOOK_DELIVERY_RETENTION_DAYS` (default **30**) are deleted opportunistically. Apply migration `20261211060000_webhook_delivery_attempts` before the history API returns rows. Until that table exists, delivery still runs and the history API returns an empty list.

## Payload & headers

```json
{
  "id": "event_or_test_id",
  "type": "RATE_LIMITED",
  "timestamp": "2026-01-01T00:00:00.000Z",
  "projectId": "…",
  "statusCode": 429,
  "method": "GET",
  "path": "/v1/items",
  "summary": "RATE_LIMITED on GET /v1/items → 429"
}
```

Headers:

- `X-RateGuard-Timestamp`: unix seconds
- `X-RateGuard-Signature`: `sha256=<hex>` over `${timestamp}.${rawBody}`

**Receiver verification (required for replay protection):**

1. Read the raw body bytes used for HMAC (do not re-serialize JSON).
2. Compute HMAC-SHA256 over `${timestamp}.${rawBody}` with the shared signing secret.
3. Compare to the hex digest in `X-RateGuard-Signature` (constant-time compare).
4. Reject if `|now - timestamp| > 300` seconds (recommended skew / replay window).

Never includes raw API keys, JWTs, bodies, query strings, or credentials.

## Security

- HTTPS only
- SSRF checks (same private/loopback/reserved protections as upstreams), re-validated at delivery
- Outbound delivery **IP-pins** validated DNS addresses (hostname kept for TLS SNI / `Host`)
- Redirects disabled
- Short timeout (~4s); at most two attempts
- Receiver response bodies drained up to **64 KiB** (not logged)
- Signing secrets encrypted at rest with AES-256-GCM (`ENCRYPTION_KEY`)
