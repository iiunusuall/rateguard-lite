-- Additive webhook delivery history. Does not rewrite ProjectWebhook secrets.

CREATE TYPE "WebhookDeliveryStatus" AS ENUM ('PENDING', 'DELIVERED', 'FAILED');
CREATE TYPE "WebhookRetryOutcome" AS ENUM ('NONE', 'SCHEDULED', 'EXHAUSTED', 'NOT_RETRYABLE');

CREATE TABLE "WebhookDeliveryAttempt" (
    "id" TEXT NOT NULL,
    "webhookId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "status" "WebhookDeliveryStatus" NOT NULL,
    "httpStatus" INTEGER,
    "failureReason" TEXT,
    "durationMs" INTEGER,
    "retryOutcome" "WebhookRetryOutcome" NOT NULL DEFAULT 'NONE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebhookDeliveryAttempt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WebhookDeliveryAttempt_webhookId_eventId_attemptNumber_key" ON "WebhookDeliveryAttempt"("webhookId", "eventId", "attemptNumber");
CREATE INDEX "WebhookDeliveryAttempt_projectId_createdAt_idx" ON "WebhookDeliveryAttempt"("projectId", "createdAt");
CREATE INDEX "WebhookDeliveryAttempt_webhookId_createdAt_idx" ON "WebhookDeliveryAttempt"("webhookId", "createdAt");

ALTER TABLE "WebhookDeliveryAttempt" ADD CONSTRAINT "WebhookDeliveryAttempt_webhookId_fkey" FOREIGN KEY ("webhookId") REFERENCES "ProjectWebhook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WebhookDeliveryAttempt" ADD CONSTRAINT "WebhookDeliveryAttempt_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
