-- CreateEnum
CREATE TYPE "GatewayEventCategory" AS ENUM ('SUCCESS', 'CLIENT_AUTH', 'RATE_LIMITED', 'UPSTREAM_ERROR', 'GATEWAY_ERROR');

-- CreateTable
CREATE TABLE "GatewayRequestEvent" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "apiKeyId" TEXT,
    "upstreamId" TEXT,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "category" "GatewayEventCategory" NOT NULL,
    "latencyMs" INTEGER,
    "rateLimited" BOOLEAN NOT NULL DEFAULT false,
    "upstreamSlug" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GatewayRequestEvent_pkey" PRIMARY KEY ("id")
);

-- Indexes for analytics aggregations
CREATE INDEX "GatewayRequestEvent_projectId_createdAt_idx" ON "GatewayRequestEvent"("projectId", "createdAt");
CREATE INDEX "GatewayRequestEvent_projectId_category_createdAt_idx" ON "GatewayRequestEvent"("projectId", "category", "createdAt");
CREATE INDEX "GatewayRequestEvent_apiKeyId_createdAt_idx" ON "GatewayRequestEvent"("apiKeyId", "createdAt");
CREATE INDEX "GatewayRequestEvent_upstreamId_createdAt_idx" ON "GatewayRequestEvent"("upstreamId", "createdAt");

-- Foreign keys
ALTER TABLE "GatewayRequestEvent" ADD CONSTRAINT "GatewayRequestEvent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GatewayRequestEvent" ADD CONSTRAINT "GatewayRequestEvent_apiKeyId_fkey" FOREIGN KEY ("apiKeyId") REFERENCES "ApiKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "GatewayRequestEvent" ADD CONSTRAINT "GatewayRequestEvent_upstreamId_fkey" FOREIGN KEY ("upstreamId") REFERENCES "Upstream"("id") ON DELETE SET NULL ON UPDATE CASCADE;
