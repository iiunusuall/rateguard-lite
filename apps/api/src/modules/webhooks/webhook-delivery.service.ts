import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GatewayEventCategory, WebhookStatus } from '@prisma/client';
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
    return this.postSigned(input.url, input.signingSecret, payload);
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
      last = await this.postSigned(webhook.url, secret, payload);
      if (last.ok) {
        return;
      }
      if (attempt < MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      }
    }
    this.logger.warn(
      `Webhook delivery exhausted retries project=${input.projectId} category=${input.category} status=${last.statusCode ?? 'n/a'} code=${last.errorCode ?? 'failed'}`,
    );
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
      if (name === 'AbortError' || name === 'TimeoutError') {
        return { ok: false, statusCode: null, errorCode: 'timeout' };
      }
      return { ok: false, statusCode: null, errorCode: 'network_error' };
    } finally {
      clearTimeout(timer);
    }
  }
}
