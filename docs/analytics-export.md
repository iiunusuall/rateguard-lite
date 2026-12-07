# Analytics export (CSV & JSON)

## Endpoint

```http
GET /v1/organizations/{orgId}/projects/{projectId}/analytics/export?format=csv&range=24h
Authorization: Bearer <session>
Cookie: (browser session)
```

| Query | Values |
|-------|--------|
| `format` | `csv` or `json` (required semantically; invalid → 400) |
| `range` | `24h`, `7d`, `30d` |
| `from` / `to` | Optional ISO datetimes (same rules as other analytics routes) |

## Response headers

- `Content-Type`: `text/csv; charset=utf-8` or `application/json; charset=utf-8`
- `Content-Disposition: attachment; filename="…"`
- `X-Export-Total-Matching`
- `X-Export-Returned`
- `X-Export-Truncated` (`true`/`false`)
- `X-Export-Max-Rows` (currently **5000**)

## Row fields

Sanitized event columns only:

`createdAt`, `category`, `method`, `path`, `statusCode`, `latencyMs`, `rateLimited`, `apiKeyName`, `apiKeyPrefix`, `upstreamName`, `upstreamSlug`

JSON exports also include `meta` (range, truncation flags) and `summary` totals.

## Security

- Never includes raw API keys, JWTs, invitation tokens, passwords, SMTP secrets, bodies, or query strings.
- CSV cells are escaped; values starting with `=`, `+`, `-`, `@`, tab, or CR are neutralized against spreadsheet formula injection.
- Authorization: JWT session plus organization role **OWNER or ADMIN** (MEMBER and BILLING are denied). Project must belong to the organization.

## UI

Project Monitoring → **Export analytics** → Download CSV / Download JSON for the selected preset range.
