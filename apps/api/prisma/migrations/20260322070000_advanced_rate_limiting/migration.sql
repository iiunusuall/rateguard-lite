-- Phase 7: Advanced rate limiting (additive, non-destructive)
-- DO NOT apply without explicit operator approval.

CREATE TYPE "RateLimitRuleScope" AS ENUM ('API_KEY', 'CLIENT_IP', 'USER', 'ENDPOINT');

ALTER TABLE "RateLimitPolicy" ADD COLUMN "extraWindows" JSONB;
ALTER TABLE "RateLimitPolicy" ADD COLUMN "burstLimit" INTEGER;
ALTER TABLE "RateLimitPolicy" ADD COLUMN "burstWindowSeconds" INTEGER;
ALTER TABLE "RateLimitPolicy" ADD COLUMN "quotaLimit" INTEGER;
ALTER TABLE "RateLimitPolicy" ADD COLUMN "quotaPeriodSeconds" INTEGER;

CREATE TABLE "RateLimitRule" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "policyId" TEXT,
    "name" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "scope" "RateLimitRuleScope" NOT NULL,
    "matchMethod" TEXT,
    "matchPathPrefix" TEXT,
    "limit" INTEGER NOT NULL,
    "windowSeconds" INTEGER NOT NULL,
    "status" "PolicyStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitRule_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RateLimitRule_projectId_status_idx" ON "RateLimitRule"("projectId", "status");
CREATE INDEX "RateLimitRule_policyId_status_idx" ON "RateLimitRule"("policyId", "status");
CREATE INDEX "RateLimitRule_projectId_priority_idx" ON "RateLimitRule"("projectId", "priority");

ALTER TABLE "RateLimitRule" ADD CONSTRAINT "RateLimitRule_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RateLimitRule" ADD CONSTRAINT "RateLimitRule_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "RateLimitPolicy"("id") ON DELETE CASCADE ON UPDATE CASCADE;
