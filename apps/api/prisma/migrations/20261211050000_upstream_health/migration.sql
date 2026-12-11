-- Additive Upstream health-check fields (Phase 10.5 Task 3).
-- Manual on-demand probes; UNKNOWN until the first check.

CREATE TYPE "UpstreamHealthStatus" AS ENUM ('UNKNOWN', 'HEALTHY', 'UNHEALTHY');

ALTER TABLE "Upstream" ADD COLUMN "healthStatus" "UpstreamHealthStatus" NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE "Upstream" ADD COLUMN "lastHealthCheckAt" TIMESTAMP(3);
ALTER TABLE "Upstream" ADD COLUMN "lastHealthSuccessAt" TIMESTAMP(3);
ALTER TABLE "Upstream" ADD COLUMN "lastHealthFailureAt" TIMESTAMP(3);
ALTER TABLE "Upstream" ADD COLUMN "lastHealthLatencyMs" INTEGER;
ALTER TABLE "Upstream" ADD COLUMN "lastHealthStatusCode" INTEGER;
ALTER TABLE "Upstream" ADD COLUMN "lastHealthError" TEXT;
