import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  GatewayEventCategory,
  WebhookStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  assertSafeUpstreamUrl,
  UnsafeUpstreamUrlError,
} from '../gateway/ssrf.util';
import {
  encryptSecret,
  generateWebhookSigningSecret,
  isEncryptionKeyConfigured,
  parseEncryptionKey,
  signingSecretHint,
  decryptSecret,
} from '../../common/crypto/secret-box.util';
import {
  isMissingWebhookSchemaError,
  isWebhookSchemaReady,
} from './webhook-schema';
import { WebhookDeliveryService } from './webhook-delivery.service';
import type {
  UpdateWebhookDto,
  UpsertWebhookDto,
  WebhookEventCategoryDto,
} from './dto/upsert-webhook.dto';

@Injectable()
export class WebhooksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly auditService: AuditService,
    private readonly delivery: WebhookDeliveryService,
  ) {}

  async get(orgId: string, projectId: string) {
    await this.assertReadyAndProject(orgId, projectId);
    const row = await this.prisma.projectWebhook.findUnique({
      where: { projectId },
    });
    return row ? this.toDto(row) : null;
  }

  async listDeliveries(orgId: string, projectId: string) {
    await this.assertReadyAndProject(orgId, projectId);
    const webhook = await this.prisma.projectWebhook.findUnique({
      where: { projectId },
    });
    if (!webhook) return [];
    try {
      const rows = await this.prisma.webhookDeliveryAttempt.findMany({
        where: { projectId, webhookId: webhook.id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      return rows.map((row) => ({
        id: row.id,
        webhookId: row.webhookId,
        projectId: row.projectId,
        eventId: row.eventId,
        category: row.category,
        attemptNumber: row.attemptNumber,
        status: row.status,
        httpStatus: row.httpStatus,
        failureReason: row.failureReason,
        durationMs: row.durationMs,
        retryOutcome: row.retryOutcome,
        createdAt: row.createdAt.toISOString(),
      }));
    } catch (error: unknown) {
      if (isMissingWebhookSchemaError(error)) return [];
      throw error;
    }
  }

  async upsert(
    orgId: string,
    projectId: string,
    actorUserId: string,
    dto: UpsertWebhookDto,
  ) {
    await this.assertReadyAndProject(orgId, projectId);
    this.requireEncryptionKey();
    await this.assertSafeHttpsUrl(dto.url);
    const categories = this.normalizeCategories(dto.eventCategories);
    const enabled = dto.enabled !== false;

    const existing = await this.prisma.projectWebhook.findUnique({
      where: { projectId },
    });

    if (existing) {
      const updated = await this.prisma.projectWebhook.update({
        where: { id: existing.id },
        data: {
          url: dto.url.trim(),
          eventCategories: categories,
          status: enabled ? WebhookStatus.ACTIVE : WebhookStatus.INACTIVE,
        },
      });
      await this.auditService.write({
        action: 'WEBHOOK_UPDATED',
        organizationId: orgId,
        actorUserId,
        entityType: 'ProjectWebhook',
        entityId: updated.id,
        metadata: {
          projectId,
          enabled,
          eventCategories: categories,
        },
      });
      return this.toDto(updated);
    }

    const rawSecret = generateWebhookSigningSecret();
    const key = parseEncryptionKey(this.config.get<string>('encryption.key'));
    const created = await this.prisma.projectWebhook.create({
      data: {
        projectId,
        url: dto.url.trim(),
        eventCategories: categories,
        status: enabled ? WebhookStatus.ACTIVE : WebhookStatus.INACTIVE,
        signingSecretEnc: encryptSecret(rawSecret, key),
        signingSecretHint: signingSecretHint(rawSecret),
      },
    });
    await this.auditService.write({
      action: 'WEBHOOK_CREATED',
      organizationId: orgId,
      actorUserId,
      entityType: 'ProjectWebhook',
      entityId: created.id,
      metadata: {
        projectId,
        enabled,
        eventCategories: categories,
      },
    });
    return {
      ...this.toDto(created),
      signingSecret: rawSecret,
    };
  }

  async update(
    orgId: string,
    projectId: string,
    actorUserId: string,
    dto: UpdateWebhookDto,
  ) {
    await this.assertReadyAndProject(orgId, projectId);
    const existing = await this.requireWebhook(projectId);
    if (dto.url) {
      await this.assertSafeHttpsUrl(dto.url);
    }
    const updated = await this.prisma.projectWebhook.update({
      where: { id: existing.id },
      data: {
        url: dto.url?.trim(),
        eventCategories: dto.eventCategories
          ? this.normalizeCategories(dto.eventCategories)
          : undefined,
        status:
          dto.enabled === undefined
            ? undefined
            : dto.enabled
              ? WebhookStatus.ACTIVE
              : WebhookStatus.INACTIVE,
      },
    });
    await this.auditService.write({
      action: 'WEBHOOK_UPDATED',
      organizationId: orgId,
      actorUserId,
      entityType: 'ProjectWebhook',
      entityId: updated.id,
      metadata: { projectId },
    });
    return this.toDto(updated);
  }

  async rotateSecret(orgId: string, projectId: string, actorUserId: string) {
    await this.assertReadyAndProject(orgId, projectId);
    this.requireEncryptionKey();
    const existing = await this.requireWebhook(projectId);
    const rawSecret = generateWebhookSigningSecret();
    const key = parseEncryptionKey(this.config.get<string>('encryption.key'));
    const updated = await this.prisma.projectWebhook.update({
      where: { id: existing.id },
      data: {
        signingSecretEnc: encryptSecret(rawSecret, key),
        signingSecretHint: signingSecretHint(rawSecret),
      },
    });
    await this.auditService.write({
      action: 'WEBHOOK_SECRET_ROTATED',
      organizationId: orgId,
      actorUserId,
      entityType: 'ProjectWebhook',
      entityId: updated.id,
      metadata: { projectId },
    });
    return {
      ...this.toDto(updated),
      signingSecret: rawSecret,
    };
  }

  async remove(orgId: string, projectId: string, actorUserId: string) {
    await this.assertReadyAndProject(orgId, projectId);
    const existing = await this.requireWebhook(projectId);
    await this.prisma.projectWebhook.delete({ where: { id: existing.id } });
    await this.auditService.write({
      action: 'WEBHOOK_DELETED',
      organizationId: orgId,
      actorUserId,
      entityType: 'ProjectWebhook',
      entityId: existing.id,
      metadata: { projectId },
    });
    return { success: true };
  }

  async sendTest(orgId: string, projectId: string, actorUserId: string) {
    await this.assertReadyAndProject(orgId, projectId);
    this.requireEncryptionKey();
    const existing = await this.requireWebhook(projectId);
    if (existing.status !== WebhookStatus.ACTIVE) {
      throw new BadRequestException('Enable the webhook before sending a test');
    }
    await this.assertSafeHttpsUrl(existing.url);
    const key = parseEncryptionKey(this.config.get<string>('encryption.key'));
    const secret = decryptSecret(existing.signingSecretEnc, key);
    const result = await this.delivery.deliverOnceForTest({
      url: existing.url,
      signingSecret: secret,
      projectId,
      webhookId: existing.id,
      eventId: `test_${Date.now()}`,
    });
    await this.auditService.write({
      action: 'WEBHOOK_TEST_SENT',
      organizationId: orgId,
      actorUserId,
      entityType: 'ProjectWebhook',
      entityId: existing.id,
      metadata: {
        projectId,
        ok: result.ok,
        statusCode: result.statusCode,
        errorCode: result.errorCode ?? null,
      },
    });
    if (!result.ok) {
      throw new BadRequestException(
        result.errorCode === 'ssrf_rejected'
          ? 'Webhook URL failed safety checks'
          : result.errorCode === 'timeout'
            ? 'Webhook receiver timed out'
            : 'Webhook test delivery failed',
      );
    }
    return {
      success: true,
      statusCode: result.statusCode,
    };
  }

  private toDto(row: {
    id: string;
    projectId: string;
    url: string;
    status: WebhookStatus;
    eventCategories: GatewayEventCategory[];
    signingSecretHint: string;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      projectId: row.projectId,
      url: row.url,
      enabled: row.status === WebhookStatus.ACTIVE,
      eventCategories: row.eventCategories,
      signingSecretHint: row.signingSecretHint,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private normalizeCategories(
    categories: WebhookEventCategoryDto[],
  ): GatewayEventCategory[] {
    const allowed = new Set<string>([
      GatewayEventCategory.RATE_LIMITED,
      GatewayEventCategory.UPSTREAM_ERROR,
      GatewayEventCategory.GATEWAY_ERROR,
    ]);
    const unique = [...new Set(categories)];
    for (const item of unique) {
      if (!allowed.has(item)) {
        throw new BadRequestException(`Unsupported webhook event: ${item}`);
      }
    }
    return unique as GatewayEventCategory[];
  }

  private requireEncryptionKey() {
    const raw = this.config.get<string>('encryption.key');
    if (!isEncryptionKeyConfigured(raw)) {
      throw new ServiceUnavailableException(
        'ENCRYPTION_KEY is not configured. Generate a 32-byte key (base64 or 64-char hex) before managing webhooks.',
      );
    }
  }

  private async assertSafeHttpsUrl(url: string) {
    const allowLoopback =
      this.config.get<boolean>('gateway.allowLoopback') === true;
    try {
      const parsed = await assertSafeUpstreamUrl(url, { allowLoopback });
      if (parsed.protocol !== 'https:') {
        throw new BadRequestException('Webhook URL must use https');
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      if (error instanceof UnsafeUpstreamUrlError) {
        throw new BadRequestException(error.message.replace(/^Upstream/, 'Webhook'));
      }
      throw new BadRequestException('Webhook URL is not allowed');
    }
  }

  private async requireWebhook(projectId: string) {
    const row = await this.prisma.projectWebhook.findUnique({
      where: { projectId },
    });
    if (!row) {
      throw new NotFoundException('Webhook is not configured for this project');
    }
    return row;
  }

  private async assertReadyAndProject(orgId: string, projectId: string) {
    const ready = await isWebhookSchemaReady(this.prisma);
    if (!ready) {
      throw new ServiceUnavailableException(
        'Webhook schema is not applied yet. Run the Phase 5C migration first.',
      );
    }
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId: orgId },
      select: { id: true },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }
  }
}
