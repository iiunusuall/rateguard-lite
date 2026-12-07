# Invitations, sharing & optional SMTP

## Invitation security

- Raw invite tokens are generated cryptographically and shown only in create/resend responses.
- Only SHA-256 hashes are stored.
- Acceptance links are built from trusted `WEB_APP_URL` (not request Host headers).
- Resend rotates the token and invalidates the previous link.

## Sharing without SMTP (recommended for most self-hosted installs)

From the Members page after creating or resending an invitation:

1. **Open Gmail** — opens a Gmail compose draft (no OAuth, no App Password required for this path).
2. **Open email application** — `mailto:` draft in the OS mail client.
3. **Copy invite link** — always available.
4. **Share invitation** — Web Share API when the browser supports it.

Important: opening a compose window does **not** mean the email was delivered. The user must click Send in that app. RateGuard cannot observe client-side send completion.

## Optional SMTP (automatic server delivery)

Set operator-managed secrets in `.env`:

```bash
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=REPLACE_WITH_SMTP_USERNAME
SMTP_PASS=REPLACE_WITH_SMTP_PASSWORD
SMTP_FROM="RateGuard Lite <noreply@example.com>"
WEB_APP_URL=http://localhost:3001
```

When fully configured, OWNER/ADMIN can use **Send with server SMTP**. Credentials are never returned by the API or shown in the browser.

Gmail App Passwords are only relevant if **you** choose to configure Gmail as an SMTP provider. They are **not** required for the Open Gmail compose button.

## Failure behavior

If SMTP is missing or delivery fails, the invitation remains pending and the UI still offers share/copy actions with the one-time URL from the immediate response.
