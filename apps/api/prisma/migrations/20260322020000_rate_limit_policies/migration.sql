-- CreateEnum
CREATE TYPE "PolicyStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateTable RateLimitPolicy
CREATE TABLE "RateLimitPolicy" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "shortLimit" INTEGER NOT NULL,
    "shortWindowSeconds" INTEGER NOT NULL,
    "longLimit" INTEGER NOT NULL,
    "longWindowSeconds" INTEGER NOT NULL,
    "status" "PolicyStatus" NOT NULL DEFAULT 'ACTIVE',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitPolicy_pkey" PRIMARY KEY ("id")
);

-- AlterTable ApiKey: optional policy binding
ALTER TABLE "ApiKey" ADD COLUMN "policyId" TEXT;

-- Indexes
CREATE INDEX "RateLimitPolicy_projectId_status_idx" ON "RateLimitPolicy"("projectId", "status");
CREATE INDEX "RateLimitPolicy_projectId_isDefault_idx" ON "RateLimitPolicy"("projectId", "isDefault");
CREATE INDEX "ApiKey_policyId_idx" ON "ApiKey"("policyId");

-- Foreign keys
ALTER TABLE "RateLimitPolicy" ADD CONSTRAINT "RateLimitPolicy_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "RateLimitPolicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: one default ACTIVE policy per existing project.
-- Prefer majority/legacy key limits when present; otherwise 60 / 10000 with 60s / 86400s windows.
DO $$
DECLARE
  p RECORD;
  policy_id TEXT;
  short_lim INTEGER;
  long_lim INTEGER;
BEGIN
  FOR p IN SELECT "id" FROM "Project" LOOP
    SELECT
      COALESCE(
        (
          SELECT ROUND(AVG(ak."requestsPerMinute"))::INTEGER
          FROM "ApiKey" ak
          WHERE ak."projectId" = p."id"
        ),
        60
      ),
      COALESCE(
        (
          SELECT ROUND(AVG(ak."requestsPerDay"))::INTEGER
          FROM "ApiKey" ak
          WHERE ak."projectId" = p."id"
        ),
        10000
      )
    INTO short_lim, long_lim;

    IF short_lim < 1 THEN short_lim := 60; END IF;
    IF long_lim < 1 THEN long_lim := 10000; END IF;

    policy_id := 'pol_' || replace(p."id", '-', '');

    INSERT INTO "RateLimitPolicy" (
      "id",
      "projectId",
      "name",
      "description",
      "shortLimit",
      "shortWindowSeconds",
      "longLimit",
      "longWindowSeconds",
      "status",
      "isDefault",
      "createdAt",
      "updatedAt"
    ) VALUES (
      policy_id,
      p."id",
      'Default',
      'Backfilled project default policy',
      short_lim,
      60,
      long_lim,
      86400,
      'ACTIVE',
      true,
      CURRENT_TIMESTAMP,
      CURRENT_TIMESTAMP
    );

    -- Bind existing keys in this project to the default policy (non-destructive).
    UPDATE "ApiKey"
    SET "policyId" = policy_id
    WHERE "projectId" = p."id" AND "policyId" IS NULL;
  END LOOP;
END $$;
