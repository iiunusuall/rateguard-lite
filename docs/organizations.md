# Organizations, members & audit

## Roles

| Role | Typical capabilities |
|------|----------------------|
| OWNER | Full org control, invite ADMIN/MEMBER, role changes |
| ADMIN | Manage MEMBER invites/membership within policy rules |
| MEMBER | Use org resources; cannot manage memberships |
| BILLING | Legacy role label; not a product billing system |

## Members UI

`/organizations/{orgId}/members` supports:

- Listing members
- Inviting teammates
- Changing roles (within permission rules)
- Removing members (with confirmation)
- Pending invitations (resend / revoke)
- Link to the audit log (OWNER/ADMIN)

## Audit log

`/organizations/{orgId}/audit` shows paginated security-relevant actions (invites, role changes, email delivery outcomes without secrets, etc.). Filters support action/entity query params on the API.
