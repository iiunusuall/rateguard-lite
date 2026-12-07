import { Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

const logger = new Logger('AnalyticsSchema');

let ready: boolean | null = null;
let probing: Promise<boolean> | null = null;

export function resetAnalyticsSchemaCacheForTests() {
  ready = null;
  probing = null;
}

export function isMissingAnalyticsSchemaError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2021' || error.code === 'P2022') {
      const meta = error.meta as { table?: string; column?: string } | undefined;
      const haystack = `${meta?.table ?? ''} ${meta?.column ?? ''} ${error.message}`.toLowerCase();
      return (
        haystack.includes('gatewayrequestevent') ||
        haystack.includes('gateway_event_category')
      );
    }
  }
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    message.includes('gatewayrequestevent') ||
    message.includes('gateway_event_category')
  );
}

export async function isAnalyticsSchemaReady(
  prisma: PrismaService,
): Promise<boolean> {
  if (ready !== null) return ready;
  if (probing) return probing;

  probing = (async () => {
    try {
      await prisma.$queryRawUnsafe('SELECT 1 FROM "GatewayRequestEvent" LIMIT 1');
      ready = true;
    } catch (error: unknown) {
      if (isMissingAnalyticsSchemaError(error)) {
        ready = false;
        logger.warn(
          'Phase 4 analytics schema is not applied; gateway metrics will not be recorded until migrate deploy.',
        );
      } else {
        // Unexpected probe failure — treat as not ready without crashing.
        ready = false;
        logger.warn(
          `Analytics schema probe failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    } finally {
      probing = null;
    }
    return ready ?? false;
  })();

  return probing;
}
