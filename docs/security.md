# Security & deployment considerations

## Secrets

- Store `JWT_SECRET`, database passwords, `REDIS_PASSWORD`, optional `ENCRYPTION_KEY`, and optional `SMTP_PASS` only in environment configuration.
- Never commit `.env`.
- API responses and logs must not echo SMTP credentials, raw API keys, invitation tokens, password-reset tokens, or reset URLs.

## AuthN / AuthZ

- Browser sessions use HttpOnly cookies with the Nest API (`Secure` in production, `SameSite=lax`).
- Organization routes require membership; many mutations further require OWNER/ADMIN.
- **Analytics and CSV/JSON export** require **OWNER or ADMIN**. MEMBER and legacy BILLING are denied.
- Analytics and export remain project-scoped and reject cross-tenant access.

### Authentication and gateway rate limiting (Redis failure)

- Login, register, forgot-password, and reset-password are rate-limited per IP via Redis (`AuthRateLimitGuard`).
- API-key gateway consumption uses the same fail-open flag (`RateLimitService`).
- **Default (all environments):** if Redis is unavailable, rate-limited paths return **503** (fail closed). Clients do not receive Redis internals.
- **Opt-in fail-open:** set `RATE_LIMIT_FAIL_OPEN=true` to allow traffic when Redis is down (logs a server warning). This is for local recovery only.
- **Production:** `RATE_LIMIT_FAIL_OPEN=true` is **rejected at startup** when `NODE_ENV=production`. Development/test alone does **not** fail open.
- `NODE_ENV=test` / `development` without the flag still fail closed — match production semantics unless you explicitly opt in.

### Password reset

- Reset tokens are stored hashed (SHA-256), expire after one hour, and are single-use.
- Successful reset invalidates the used token and any other unused tokens for that user.
- **Production:** raw tokens are never returned in API responses and are never logged. Delivery uses optional SMTP (`MailService`) with links built from trusted `WEB_APP_URL` (fallback: `CORS_ORIGIN`).
- If SMTP is not configured in production, the API returns the same generic forgot-password message and **does not create** a reset token.
- If SMTP is configured but delivery fails, the created token is invalidated immediately (details redacted in logs).
- **Development / test:** the API may include `resetToken` in the JSON response as an explicit testing hook (token may be created without SMTP). Never enable that behavior in production.

## CORS

- Credentialed cookies require an **explicit** `CORS_ORIGIN` allowlist (single origin or comma-separated list).
- **`CORS_ORIGIN=*` is rejected at startup when `NODE_ENV=production`.**
- The API does not reflect arbitrary `Origin` values with credentials.

## Gateway

- SSRF protections block private/loopback/reserved destinations by default.
- Before each outbound gateway request, DNS is resolved and **every** A/AAAA record is checked. If any address is forbidden, the request is rejected.
- The TCP connection is **IP-pinned** to addresses that passed that check (Node.js `http`/`https` custom `lookup`). The original hostname is preserved for TLS SNI, certificate verification, and the HTTP `Host` header. Redirects are not followed. Verification is repeated on every outbound request.
- **Remaining limitation:** IP pinning eliminates classic DNS rebinding between check and connect for the pinned request. It does not protect against an upstream that is itself malicious after a legitimate public IP is contacted, nor against application-level SSRF inside upstream responses.
- **`GATEWAY_ALLOW_LOOPBACK=true` cannot be enabled when `NODE_ENV=production`** (startup failure). Local development may set it; automated tests enable loopback via `NODE_ENV=test`.
- Limit request and upstream response bodies with `GATEWAY_MAX_BODY_BYTES` (default 1 MiB). Oversized upstream responses are rejected.

## Exports

- CSV formula-injection escaping is applied.
- Export row count is capped (5000) to limit resource use.

## Webhooks

- HTTPS destinations only; SSRF checks on save and delivery with the same IP-pinning strategy as the gateway.
- Signing secrets encrypted with `ENCRYPTION_KEY` (AES-256-GCM); raw secret shown once.
- Delivery is best-effort and never blocks gateway responses.
- Receiver response bodies are drained up to **64 KiB**; excess is truncated and not logged.
- HMAC headers: `X-RateGuard-Timestamp` (unix seconds) and `X-RateGuard-Signature` (`sha256=` hex over `${timestamp}.${rawBody}`).
- **Receivers should reject timestamps outside a ±300 second skew window** to limit replay. RateGuard Lite sends a fresh timestamp per attempt; enforcement of the window is the receiver’s responsibility.

## Deployment checklist

- TLS terminator in front of API and web
- Strong unique `JWT_SECRET` and a separate `ENCRYPTION_KEY` before webhooks or Upstream Bearer tokens (32-byte base64 or 64-char hex; startup rejects a malformed value)
- Explicit production `CORS_ORIGIN` (never `*`)
- Restricted database and Redis network exposure; Compose publishes those ports on `127.0.0.1` only, and Redis requires AUTH
- SMTP configured if production password-reset email delivery is required
- Regular PostgreSQL backups (and escrow for `ENCRYPTION_KEY` if webhooks are used)
- Apply Prisma migrations intentionally
- Keep Node.js on a supported LTS line (≥ 26.13 for this repo)
