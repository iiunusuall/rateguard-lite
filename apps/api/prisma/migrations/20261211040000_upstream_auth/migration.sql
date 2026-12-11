-- Additive Upstream Bearer authentication (Phase 10.5 Task 2).
-- Encrypts credentials at rest via authSecretEnc; never stores plaintext.

CREATE TYPE "UpstreamAuthMethod" AS ENUM ('NONE', 'BEARER');

ALTER TABLE "Upstream" ADD COLUMN "authMethod" "UpstreamAuthMethod" NOT NULL DEFAULT 'NONE';
ALTER TABLE "Upstream" ADD COLUMN "authSecretEnc" TEXT;
ALTER TABLE "Upstream" ADD COLUMN "authSecretHint" TEXT;
