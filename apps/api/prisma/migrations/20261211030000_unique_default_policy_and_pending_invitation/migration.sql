-- RG-2026-11 / RG-2026-12: database uniqueness for default policies and pending invitations.
-- Additive only. Fails loudly if existing duplicates would violate the new indexes.
-- Does not delete or rewrite application data.

-- ---------------------------------------------------------------------------
-- Preflight: multiple default policies per project
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  sample text;
  dup_projects integer;
BEGIN
  SELECT COUNT(*)::int INTO dup_projects
  FROM (
    SELECT "projectId"
    FROM "RateLimitPolicy"
    WHERE "isDefault" = true
    GROUP BY "projectId"
    HAVING COUNT(*) > 1
  ) d;

  IF dup_projects > 0 THEN
    SELECT string_agg(
      format('projectId=%s ids=[%s]', "projectId", id_list),
      '; '
    )
    INTO sample
    FROM (
      SELECT
        "projectId",
        string_agg("id", ', ' ORDER BY "createdAt", "id") AS id_list
      FROM "RateLimitPolicy"
      WHERE "isDefault" = true
      GROUP BY "projectId"
      HAVING COUNT(*) > 1
      LIMIT 20
    ) x;

    RAISE EXCEPTION
      'RG-2026-11 migration blocked: % project(s) have multiple isDefault=true policies. Resolve duplicates before retrying. Samples: %',
      dup_projects,
      COALESCE(sample, '(none)');
  END IF;
END $$;

-- At most one default RateLimitPolicy per project.
CREATE UNIQUE INDEX "RateLimitPolicy_one_default_per_project_uidx"
ON "RateLimitPolicy" ("projectId")
WHERE "isDefault" = true;

-- ---------------------------------------------------------------------------
-- Preflight: multiple PENDING invitations per org + email
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  sample text;
  dup_pairs integer;
BEGIN
  SELECT COUNT(*)::int INTO dup_pairs
  FROM (
    SELECT "organizationId", "email"
    FROM "OrganizationInvitation"
    WHERE "status" = 'PENDING'
    GROUP BY "organizationId", "email"
    HAVING COUNT(*) > 1
  ) d;

  IF dup_pairs > 0 THEN
    SELECT string_agg(
      format('org=%s email=%s ids=[%s]', "organizationId", "email", id_list),
      '; '
    )
    INTO sample
    FROM (
      SELECT
        "organizationId",
        "email",
        string_agg("id", ', ' ORDER BY "createdAt", "id") AS id_list
      FROM "OrganizationInvitation"
      WHERE "status" = 'PENDING'
      GROUP BY "organizationId", "email"
      HAVING COUNT(*) > 1
      LIMIT 20
    ) x;

    RAISE EXCEPTION
      'RG-2026-12 migration blocked: % organization/email pair(s) have multiple PENDING invitations. Resolve duplicates before retrying. Samples: %',
      dup_pairs,
      COALESCE(sample, '(none)');
  END IF;
END $$;

-- At most one PENDING invitation per organization + email.
-- Email values must already be application-normalized (trim + lower-case).
CREATE UNIQUE INDEX "OrganizationInvitation_one_pending_per_org_email_uidx"
ON "OrganizationInvitation" ("organizationId", "email")
WHERE "status" = 'PENDING';
