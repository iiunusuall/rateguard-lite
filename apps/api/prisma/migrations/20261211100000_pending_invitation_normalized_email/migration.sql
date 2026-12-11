-- RG-2026-13: PostgreSQL uniqueness for PENDING invitations on normalized email.
-- Additive only. Does not delete, merge, or rewrite invitation rows.
-- Does not modify migration 20261211030000 (exact-email partial unique index remains).
--
-- Normalization expression (must match preflight docs and this index):
--   lower(btrim("email"))
--
-- This migration has not been applied to Production. Operators must run the
-- read-only preflight query in docs/database.md before deploy and resolve any
-- duplicate groups deliberately if the DO block fails.

-- ---------------------------------------------------------------------------
-- Preflight: multiple PENDING invitations per org + normalized email
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  sample text;
  dup_pairs integer;
BEGIN
  SELECT COUNT(*)::int INTO dup_pairs
  FROM (
    SELECT "organizationId", lower(btrim("email")) AS normalized_email
    FROM "OrganizationInvitation"
    WHERE "status" = 'PENDING'
    GROUP BY "organizationId", lower(btrim("email"))
    HAVING COUNT(*) > 1
  ) d;

  IF dup_pairs > 0 THEN
    SELECT string_agg(
      format(
        'org=%s normalized_email=%s ids=[%s] stored_emails=[%s]',
        "organizationId",
        normalized_email,
        id_list,
        email_list
      ),
      '; '
    )
    INTO sample
    FROM (
      SELECT
        "organizationId",
        lower(btrim("email")) AS normalized_email,
        string_agg("id", ', ' ORDER BY "createdAt", "id") AS id_list,
        string_agg("email", ', ' ORDER BY "createdAt", "id") AS email_list
      FROM "OrganizationInvitation"
      WHERE "status" = 'PENDING'
      GROUP BY "organizationId", lower(btrim("email"))
      HAVING COUNT(*) > 1
      LIMIT 20
    ) x;

    RAISE EXCEPTION
      'RG-2026-13 migration blocked: % organization/normalized-email pair(s) have multiple PENDING invitations (case/whitespace variants). Resolve duplicates deliberately before retrying. Samples: %',
      dup_pairs,
      COALESCE(sample, '(none)');
  END IF;
END $$;

-- At most one PENDING invitation per organization + normalized email.
-- Keeps OrganizationInvitation_one_pending_per_org_email_uidx (exact email).
CREATE UNIQUE INDEX "OrganizationInvitation_one_pending_per_org_email_norm_uidx"
ON "OrganizationInvitation" ("organizationId", (lower(btrim("email"))))
WHERE "status" = 'PENDING';
