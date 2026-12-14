import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async write(params: {
    action: string;
    organizationId?: string | null;
    actorUserId?: string | null;
    entityType?: string | null;
    entityId?: string | null;
    metadata?: Prisma.InputJsonValue;
  }) {
    return this.prisma.auditLog.create({
      data: {
        action: params.action,
        organizationId: params.organizationId ?? null,
        actorUserId: params.actorUserId ?? null,
        entityType: params.entityType ?? null,
        entityId: params.entityId ?? null,
        metadata: params.metadata,
      },
    });
  }

  async listForOrganization(
    organizationId: string,
    options: {
      page?: number;
      pageSize?: number;
      action?: string;
      entityType?: string;
      from?: Date;
      to?: Date;
    } = {},
  ) {
    const page = Math.max(options.page ?? 1, 1);
    const pageSize = Math.min(Math.max(options.pageSize ?? 20, 1), 100);
    const { from, to } = options;
    const where: Prisma.AuditLogWhereInput = {
      organizationId,
      ...(options.action ? { action: options.action } : {}),
      ...(options.entityType ? { entityType: options.entityType } : {}),
      ...(from || to
        ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          actor: { select: { id: true, email: true, name: true } },
        },
      }),
    ]);

    return {
      page,
      pageSize,
      total,
      items: rows.map((row) => ({
        id: row.id,
        organizationId: row.organizationId,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        metadata: this.sanitizeMetadata(row.metadata),
        createdAt: row.createdAt.toISOString(),
        actor: row.actor
          ? {
              id: row.actor.id,
              email: row.actor.email,
              name: row.actor.name,
            }
          : null,
      })),
    };
  }

  /** Strip any accidentally stored secret-like keys from JSON metadata. */
  private sanitizeMetadata(
    metadata: Prisma.JsonValue | null,
  ): Record<string, unknown> | null {
    if (metadata == null || typeof metadata !== 'object' || Array.isArray(metadata)) {
      return null;
    }
    const blocked = new Set([
      'token',
      'rawToken',
      'inviteUrl',
      'invitationToken',
      'rawKey',
      'password',
      'secret',
      'authorization',
    ]);
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(metadata as Record<string, unknown>)) {
      if (blocked.has(key.toLowerCase())) continue;
      out[key] = value;
    }
    return out;
  }
}
