import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';

let cachedReady: boolean | null = null;

export function resetWebhookSchemaCacheForTests() {
  cachedReady = null;
}

export function isMissingWebhookSchemaError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return error.code === 'P2021' || error.code === 'P2010';
  }
  const message = error instanceof Error ? error.message : String(error);
  return /ProjectWebhook|WebhookDeliveryAttempt|WebhookStatus|WebhookDeliveryStatus|does not exist|relation .* does not exist/i.test(
    message,
  );
}

export async function isWebhookSchemaReady(
  prisma: PrismaService,
): Promise<boolean> {
  if (cachedReady === true) return true;
  try {
    await prisma.$queryRawUnsafe(
      'SELECT 1 FROM "ProjectWebhook" LIMIT 0',
    );
    cachedReady = true;
    return true;
  } catch (error) {
    if (isMissingWebhookSchemaError(error)) {
      cachedReady = false;
      return false;
    }
    throw error;
  }
}
