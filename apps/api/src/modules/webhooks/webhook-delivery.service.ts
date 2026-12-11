import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  GatewayEventCategory,
  WebhookDeliveryStatus,
  WebhookRetryOutcome,
  WebhookStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  WEBHOOK_MAX_RESPONSE_BYTES,
  pinnedHttpRequest,
} from '../gateway/pinned-http.util';
import {
  resolveAndValidateUpstreamUrl,
  UnsafeUpstreamUrlError,
} from '../gateway/ssrf.util';
import {
  decryptSecret,
  parseEncryptionKey,
  signWebhookPayload,
} from '../../common/crypto/secret-box.util';
import {
  isMissingWebhookSchemaError,
  isWebhookSchemaReady,
} from './webhook-schema';

export const WEBHOOK_NOTIFY_CATEGORIES: ReadonlySet<GatewayEventCategory> =
  new Set([
    GatewayEventCategory.RATE_LIMITED,
    GatewayEventCategory.UPSTREAM_ERROR,
    GatewayEventCategory.GATEWAY_ERROR,
  ]);

export type WebhookNotifyInput = {
  eventId: string;
  projectId: string;
  category: GatewayEventCategory;
  statusCode: number;
  method: string;
  path: string;
  latencyMs: number | null;
  upstreamSlug: string | null;
  createdAt: Date;
};

const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 250;
const TIMEOUT_MS = 4000;
/** Outbound JSON payload size cap (same magnitude as response drain). */
const MAX_PAYLOAD_BYTES = WEBHOOK_MAX_RESPONSE_BYTES;

@Injectable()
export class WebhookDeliveryService {
  private readonly logger = new Logger(WebhookDeliveryService.name);
  private lastHistoryPruneAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Best-effort outbound notify. Never throws to callers; never blocks gateway.
   */
  notify(input: WebhookNotifyInput): void {
    if (!WEBHOOK_NOTIFY_CATEGORIES.has(input.category)) {
      return;
    }
    void this.deliver(input).catch((error: unknown) => {
      if (isMissingWebhookSchemaError(error)) {
        return;
      }
      this.logger.warn(
        `Webhook notify failed for project=${input.projectId} category=${input.category} (details redacted)`,
      );
      void error;
    });
  }

  async deliverOnceForTest(input: {
    url: string;
    signingSecret: string;
    projectId: string;
    webhookId?: string;
    eventId?: string;
  }): Promise<{ ok: boolean; statusCode: number | null; errorCode?: string }> {
    const payload = {
      id: `test_${Date.now()}`,
      type: 'WEBHOOK_TEST',
      timestamp: new Date().toISOString(),
      projectId: input.projectId,
      statusCode: null,
      method: null,
      path: null,
      summary: 'RateGuard Lite webhook test notification',
    };
    const eventId = input.eventId ?? payload.id;
    if (input.webhookId) {
      await this.markAttempt({
        webhookId: input.webhookId,
        projectId: input.projectId,
        eventId,
        category: 'WEBHOOK_TEST',
        attemptNumber: 1,
        status: WebhookDeliveryStatus.PENDING,
        retryOutcome: WebhookRetryOutcome.NONE,
      });
    }
    const started = Date.now();
    const result = await this.postSigned(
      input.url,
      input.signingSecret,
      payload,
    );
    if (input.webhookId) {
      const retryable = isRetryableDeliveryFailure(result);
      await this.markAttempt({
        webhookId: input.webhookId,
        projectId: input.projectId,
        eventId,
        category: 'WEBHOOK_TEST',
        attemptNumber: 1,
        status: result.ok
          ? WebhookDeliveryStatus.DELIVERED
          : WebhookDeliveryStatus.FAILED,
        httpStatus: result.statusCode,
        failureReason: result.ok ? null : safeFailureReason(result.errorCode),
        durationMs: Date.now() - started,
        retryOutcome: result.ok
          ? WebhookRetryOutcome.NONE
          : retryable
            ? WebhookRetryOutcome.EXHAUSTED
            : WebhookRetryOutcome.NOT_RETRYABLE,
      });
    }
    return result;
  }

  private async deliver(input: WebhookNotifyInput) {
    const ready = await isWebhookSchemaReady(this.prisma);
    if (!ready) return;

    const webhook = await this.prisma.projectWebhook.findFirst({
      where: {
        projectId: input.projectId,
        status: WebhookStatus.ACTIVE,
      },
    });
    if (!webhook) return;
    if (!webhook.eventCategories.includes(input.category)) return;

    let secret: string;
    try {
      const key = parseEncryptionKey(
        this.config.get<string>('encryption.key'),
      );
      secret = decryptSecret(webhook.signingSecretEnc, key);
    } catch {
      this.logger.warn(
        `Webhook secret unavailable for project=${input.projectId} (encryption key missing or invalid ciphertext)`,
      );
      return;
    }

    const payload = {
      id: input.eventId,
      type: input.category,
      timestamp: input.createdAt.toISOString(),
      projectId: input.projectId,
      statusCode: input.statusCode,
      method: input.method,
      path: input.path,
      latencyMs: input.latencyMs,
      upstreamSlug: input.upstreamSlug,
      summary: `${input.category} on ${input.method} ${input.path} → ${input.statusCode}`,
    };

    let last: { ok: boolean; statusCode: number | null; errorCode?: string } = {
      ok: false,
      statusCode: null,
    };
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      await this.markAttempt({
        webhookId: webhook.id,
        projectId: input.projectId,
        eventId: input.eventId,
        category: input.category,
        attemptNumber: attempt,
        status: WebhookDeliveryStatus.PENDING,
        retryOutcome: WebhookRetryOutcome.NONE,
      });
      const started = Date.now();
      last = await this.postSigned(webhook.url, secret, payload);
      const retryable = !last.ok && isRetryableDeliveryFailure(last);
      const willRetry = retryable && attempt < MAX_ATTEMPTS;
      await this.markAttempt({
        webhookId: webhook.id,
        projectId: input.projectId,
        eventId: input.eventId,
        category: input.category,
        attemptNumber: attempt,
        status: last.ok
          ? WebhookDeliveryStatus.DELIVERED
          : WebhookDeliveryStatus.FAILED,
        httpStatus: last.statusCode,
        failureReason: last.ok ? null : safeFailureReason(last.errorCode),
        durationMs: Date.now() - started,
        retryOutcome: last.ok
          ? WebhookRetryOutcome.NONE
          : willRetry
            ? WebhookRetryOutcome.SCHEDULED
            : retryable
              ? WebhookRetryOutcome.EXHAUSTED
              : WebhookRetryOutcome.NOT_RETRYABLE,
      });
      if (last.ok || !willRetry) {
        if (!last.ok) {
          this.logger.warn(
            `Webhook delivery stopped project=${input.projectId} category=${input.category} status=${last.statusCode ?? 'n/a'} code=${safeFailureReason(last.errorCode) ?? 'failed'}`,
          );
        }
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }

  private async markAttempt(input: {
    webhookId: string;
    projectId: string;
    eventId: string;
    category: string;
    attemptNumber: number;
    status: WebhookDeliveryStatus;
    httpStatus?: number | null;
    failureReason?: string | null;
    durationMs?: number | null;
    retryOutcome: WebhookRetryOutcome;
  }): Promise<void> {
    if (!input.webhookId) return;
    const attempts = this.prisma.webhookDeliveryAttempt;
    if (!attempts) return;
    const eventId = input.eventId.replace(/[^\w.-]/g, '').slice(0, 128);
    const category = input.category.replace(/[^\w]/g, '').slice(0, 64);
    if (!eventId || !category) return;
    try {
      await attempts.upsert({
        where: {
          webhookId_eventId_attemptNumber: {
            webhookId: input.webhookId,
            eventId,
            attemptNumber: input.attemptNumber,
          },
        },
        create: {
          webhookId: input.webhookId,
          projectId: input.projectId,
          eventId,
          category,
          attemptNumber: input.attemptNumber,
          status: input.status,
          httpStatus: input.httpStatus ?? null,
          failureReason: input.failureReason ?? null,
          durationMs:
            input.durationMs == null
              ? null
              : Math.max(0, Math.min(Math.round(input.durationMs), 600_000)),
          retryOutcome: input.retryOutcome,
        },
        update: {
          status: input.status,
          httpStatus: input.httpStatus ?? null,
          failureReason: input.failureReason ?? null,
          durationMs:
            input.durationMs == null
              ? null
              : Math.max(0, Math.min(Math.round(input.durationMs), 600_000)),
          retryOutcome: input.retryOutcome,
        },
      });
      await this.maybePruneHistory();
    } catch (error: unknown) {
      if (isMissingWebhookSchemaError(error)) return;
      this.logger.warn(
        `Webhook delivery history write failed for project=${input.projectId} (details redacted)`,
      );
    }
  }

  private async maybePruneHistory(): Promise<void> {
    const now = Date.now();
    if (now - this.lastHistoryPruneAt < 60 * 60 * 1000) return;
    this.lastHistoryPruneAt = now;
    const configured = Number(
      this.config.get<number>('webhooks.deliveryRetentionDays'),
    );
    const days =
      Number.isFinite(configured) && configured >= 1
        ? Math.min(Math.floor(configured), 3650)
        : 30;
    const cutoff = new Date(now - days * 24 * 60 * 60 * 1000);
    try {
      await this.prisma.webhookDeliveryAttempt.deleteMany({
        where: { createdAt: { lt: cutoff } },
      });
    } catch (error: unknown) {
      if (!isMissingWebhookSchemaError(error)) {
        this.logger.warn('Webhook delivery retention prune failed');
      }
    }
  }

  private async postSigned(
    url: string,
    signingSecret: string,
    payload: Record<string, unknown>,
  ): Promise<{ ok: boolean; statusCode: number | null; errorCode?: string }> {
    const allowLoopback =
      this.config.get<boolean>('gateway.allowLoopback') === true;

    let resolved;
    try {
      resolved = await resolveAndValidateUpstreamUrl(url, { allowLoopback });
      if (resolved.url.protocol !== 'https:') {
        return { ok: false, statusCode: null, errorCode: 'https_required' };
      }
    } catch (error) {
      if (error instanceof UnsafeUpstreamUrlError) {
        return { ok: false, statusCode: null, errorCode: 'ssrf_rejected' };
      }
      return { ok: false, statusCode: null, errorCode: 'url_invalid' };
    }

    const body = JSON.stringify(payload);
    if (Buffer.byteLength(body, 'utf8') > MAX_PAYLOAD_BYTES) {
      return { ok: false, statusCode: null, errorCode: 'payload_too_large' };
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signWebhookPayload(signingSecret, timestamp, body);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const extraCa = this.config.get<string>('gateway.testExtraCaPem');
      const response = await pinnedHttpRequest(resolved.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'RateGuard-Lite-Webhook/1.0',
          'X-RateGuard-Timestamp': String(timestamp),
          'X-RateGuard-Signature': `sha256=${signature}`,
        },
        body,
        signal: controller.signal,
        addresses: resolved.addresses,
        maxResponseBytes: WEBHOOK_MAX_RESPONSE_BYTES,
        // Never buffer unbounded receiver bodies; oversized drains are truncated.
        throwOnOversized: false,
        // Test / private-PKI only. Production leaves this unset; verification stays on.
        ...(extraCa ? { ca: extraCa } : {}),
      });

      if (response.truncated) {
        this.logger.warn(
          'Webhook receiver response truncated after size limit (body not logged)',
        );
      }

      if (response.statusCode >= 200 && response.statusCode < 300) {
        return { ok: true, statusCode: response.statusCode };
      }
      return {
        ok: false,
        statusCode: response.statusCode,
        errorCode: 'receiver_error',
      };
    } catch (error: unknown) {
      const name = error instanceof Error ? error.name : '';
      // AbortController timeout may surface as AbortError or as a socket error
      // from req.destroy() racing the abort listener — treat aborted signal as timeout.
      if (
        name === 'AbortError' ||
        name === 'TimeoutError' ||
        controller.signal.aborted
      ) {
        return { ok: false, statusCode: null, errorCode: 'timeout' };
      }
      return { ok: false, statusCode: null, errorCode: 'network_error' };
    } finally {
      clearTimeout(timer);
    }
  }
}

export function isRetryableDeliveryFailure(result: {
  ok: boolean;
  statusCode: number | null;
  errorCode?: string;
}): boolean {
  if (result.ok) return false;
  if (result.errorCode === 'timeout' || result.errorCode === 'network_error') {
    return true;
  }
  if (result.errorCode === 'receiver_error') {
    const status = result.statusCode ?? 0;
    return status === 408 || status === 429 || status >= 500;
  }
  return false;
}

/** Allow only short machine codes. Never persist exception text or URLs. */
export function safeFailureReason(code: string | undefined): string | null {
  if (!code) return null;
  const cleaned = code.replace(/[^a-z0-9_]/gi, '').slice(0, 64);
  return cleaned || null;
}
