-- CreateEnum
CREATE TYPE "UpstreamStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateTable
CREATE TABLE "Upstream" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "status" "UpstreamStatus" NOT NULL DEFAULT 'ACTIVE',
    "connectTimeoutMs" INTEGER NOT NULL DEFAULT 10000,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Upstream_pkey" PRIMARY KEY ("id")
);

-- Indexes
CREATE UNIQUE INDEX "Upstream_projectId_slug_key" ON "Upstream"("projectId", "slug");
CREATE INDEX "Upstream_projectId_status_idx" ON "Upstream"("projectId", "status");

-- Foreign keys
ALTER TABLE "Upstream" ADD CONSTRAINT "Upstream_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
