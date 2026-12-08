import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GatewayEventCategory } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  isAnalyticsSchemaReady,
  isMissingAnalyticsSchemaError,
} from './analytics-schema';
import { WebhookDeliveryService } from '../webhooks/webhook-delivery.service';

export type RecordGatewayEventInput = {
  projectId: string;
  apiKeyId?: string | null;
  upstreamId?: string | null;
  method: string;
  path: string;
  statusCode: number;
  category: GatewayEventCategory;
  latencyMs?: number | null;
  rateLimited?: boolean;
  upstreamSlug?: string | null;
};

@Injectable()
export class AnalyticsCollector {
  private readonly logger = new Logger(AnalyticsCollector.name);
  private lastPruneAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional() private readonly webhookDelivery?: WebhookDeliveryService,
  ) {}

  /**
   * Best-effort fire-and-forget write. Never throws to callers.
   */
  record(input: RecordGatewayEventInput): void {
    void this.persist(input).catch((error: unknown) => {
      if (isMissingAnalyticsSchemaError(error)) {
        return;
      }
      this.logger.warn(
        `Failed to record gateway analytics event: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    });
  }

  private async persist(input: RecordGatewayEventInput) {
    const ready = await isAnalyticsSchemaReady(this.prisma);
    if (!ready) return;

    const method = this.sanitizeToken(input.method, 16).toUpperCase() || 'GET';
    const path = this.normalizePath(input.path);
    const upstreamSlug = input.upstreamSlug
      ? this.sanitizeToken(input.upstreamSlug, 64)
      : null;

    const latencyMs =
      input.latencyMs == null
        ? null
        : Math.max(0, Math.min(Math.round(input.latencyMs), 600_000));

    const created = await this.prisma.gatewayRequestEvent.create({
      data: {
        projectId: input.projectId,
        apiKeyId: input.apiKeyId ?? null,
        upstreamId: input.upstreamId ?? null,
        method,
        path,
        statusCode: input.statusCode,
        category: input.category,
        latencyMs,
        rateLimited: input.rateLimited === true,
        upstreamSlug,
      },
    });

    // Non-blocking: never awaits webhook HTTP; never affects gateway latency.
    this.webhookDelivery?.notify({
      eventId: created.id,
      projectId: created.projectId,
      category: created.category,
      statusCode: created.statusCode,
      method: created.method,
      path: created.path,
      latencyMs: created.latencyMs,
      upstreamSlug: created.upstreamSlug,
      createdAt: created.createdAt,
    });

    await this.maybePrune();
  }

  private async maybePrune() {
    const now = Date.now();
    if (now - this.lastPruneAt < 60 * 60 * 1000) {
      return;
    }
    this.lastPruneAt = now;
    const retentionDays =
      this.config.get<number>('analytics.retentionDays') ?? 90;
    const cutoff = new Date(now - retentionDays * 24 * 60 * 60 * 1000);
    try {
      await this.prisma.gatewayRequestEvent.deleteMany({
        where: { createdAt: { lt: cutoff } },
      });
    } catch (error: unknown) {
      if (!isMissingAnalyticsSchemaError(error)) {
        this.logger.warn(
          `Analytics retention prune failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  private sanitizeToken(value: string, max: number): string {
    return value
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim()
      .slice(0, max);
  }

  /** Strip query string and collapse path to a safe, bounded route. */
  normalizePath(rawPath: string): string {
    const withoutQuery = (rawPath.split('?')[0] ?? '/').trim() || '/';
    const cleaned = withoutQuery
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .replace(/\/{2,}/g, '/')
      .slice(0, 256);
    return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  }

  /**
   * Classify a failure raised by RateGuard itself. A completed upstream
   * response uses categorizeProxiedStatus so an upstream 404 or 429 is not
   * stored as a gateway outage or as this service's rate limiter.
   */
  categorizeStatus(statusCode: number, rateLimited = false): GatewayEventCategory {
    if (rateLimited || statusCode === 429) {
      return GatewayEventCategory.RATE_LIMITED;
    }
    if (statusCode === 401 || statusCode === 403) {
      return GatewayEventCategory.CLIENT_AUTH;
    }
    if (statusCode >= 200 && statusCode < 400) {
      return GatewayEventCategory.SUCCESS;
    }
    if (statusCode === 502 || statusCode === 503 || statusCode === 504) {
      return GatewayEventCategory.UPSTREAM_ERROR;
    }
    if (statusCode >= 500) {
      return GatewayEventCategory.GATEWAY_ERROR;
    }
    if (statusCode >= 400) {
      return GatewayEventCategory.GATEWAY_ERROR;
    }
    return GatewayEventCategory.GATEWAY_ERROR;
  }

  /** The gateway reached the upstream. The status belongs to that upstream. */
  categorizeProxiedStatus(statusCode: number): GatewayEventCategory {
    if (statusCode >= 200 && statusCode < 400) {
      return GatewayEventCategory.SUCCESS;
    }
    if (statusCode >= 400) {
      return GatewayEventCategory.UPSTREAM_ERROR;
    }
    return GatewayEventCategory.GATEWAY_ERROR;
  }
}
