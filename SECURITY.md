# Security Policy

## Supported versions

Security fixes are applied to the latest published source on the default branch of this repository. There is no separate long-term support (LTS) train at this time.

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

### Preferred: GitHub private vulnerability reporting

If this repository has [GitHub private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability) enabled:

1. Open the repository’s **Security** tab.
2. Choose **Report a vulnerability** (or **Advisories** → report).
3. Include a clear description, impact, affected versions/commits, and reproduction steps when possible.
4. Omit production secrets, customer data, and live credentials from the report.

Maintainers will acknowledge and triage reports through GitHub’s advisory workflow when that feature is available on the published repository.

### If private reporting is not available

Use a **private** maintainer contact channel provided by the repository owner (for example a maintainer GitHub security contact listed on the profile or organization). Do not invent or assume an email address that is not published by the maintainers.

If you cannot find a private channel, open a **minimal** public issue that states only that you wish to report a security issue and ask maintainers how to proceed — without including exploit details.

## Scope examples

In scope (non-exhaustive):

- Authentication / session handling
- API key storage and validation
- Organization RBAC bypasses
- Gateway SSRF or request smuggling issues
- Rate-limit bypasses that undermine tenant isolation
- Secret leakage in logs, exports, or API responses
- Webhook signing / encryption flaws

Out of scope (typical):

- Denial-of-service from unbounded legitimate traffic without a concrete product defect
- Issues that require already-compromised host or stolen operator secrets
- Social engineering of operators

## Safe harbor

We appreciate good-faith research. Please:

- Avoid privacy violations, data destruction, and service disruption beyond what is needed to demonstrate the issue
- Give maintainers reasonable time to respond before public disclosure
- Not access data that is not yours

## Operator hardening

Self-hosted operators should follow [docs/security.md](docs/security.md), keep secrets out of Git, and apply database migrations deliberately on production systems ([docs/database.md](docs/database.md)).
