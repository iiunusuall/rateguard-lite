import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  OrgRole,
  Prisma,
  Upstream,
  UpstreamAuthMethod,
  UpstreamHealthStatus,
  UpstreamStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { slugify, uniqueSlug } from '../../common/utils/slug.util';
import {
  SecretBoxError,
  encryptSecret,
  isEncryptionKeyConfigured,
  parseEncryptionKey,
  signingSecretHint,
} from '../../common/crypto/secret-box.util';
import {
  UnsafeUpstreamUrlError,
  assertSafeUpstreamUrl,
} from '../gateway/ssrf.util';
import { CreateUpstreamDto } from './dto/create-upstream.dto';
import { UpdateUpstreamDto } from './dto/update-upstream.dto';

export type UpstreamPublicDto = {
  id: string;
  projectId: string;
  name: string;
  slug: string;
  baseUrl: string;
  status: UpstreamStatus;
  connectTimeoutMs: number;
  authMethod: UpstreamAuthMethod;
  authConfigured: boolean;
  authSecretHint: string | null;
  healthStatus: UpstreamHealthStatus;
  lastHealthCheckAt: Date | null;
  lastHealthSuccessAt: Date | null;
  lastHealthFailureAt: Date | null;
  lastHealthLatencyMs: number | null;
  lastHealthStatusCode: number | null;
  lastHealthError: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
};

@Injectable()
export class UpstreamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly config: ConfigService,
  ) {}

  async create(
    orgId: string,
    projectId: string,
    userId: string,
    dto: CreateUpstreamDto,
    actorRole: OrgRole,
  ) {
    await this.assertProjectInOrg(orgId, projectId);
    if (dto.bearerToken) {
      this.assertCanManageAuth(actorRole);
    }
    await this.assertSafeBaseUrl(dto.baseUrl);

    const slug = await this.allocateSlug(projectId, dto.slug ?? dto.name);
    const authFields = dto.bearerToken
      ? this.encryptBearerToken(dto.bearerToken)
      : {
          authMethod: UpstreamAuthMethod.NONE,
          authSecretEnc: null as string | null,
          authSecretHint: null as string | null,
        };

    try {
      const upstream = await this.prisma.upstream.create({
        data: {
          projectId,
          name: dto.name.trim(),
          slug,
          baseUrl: this.normalizeBaseUrl(dto.baseUrl),
          connectTimeoutMs: dto.connectTimeoutMs ?? 10_000,
          metadata: this.toJsonInput(dto.metadata),
          status: UpstreamStatus.ACTIVE,
          authMethod: authFields.authMethod,
          authSecretEnc: authFields.authSecretEnc,
          authSecretHint: authFields.authSecretHint,
        },
      });

      await this.auditService.write({
        action: 'UPSTREAM_CREATED',
        organizationId: orgId,
        actorUserId: userId,
        entityType: 'Upstream',
        entityId: upstream.id,
        metadata: {
          name: upstream.name,
          slug: upstream.slug,
          authMethod: upstream.authMethod,
        },
      });

      return this.toPublicDto(upstream);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Upstream slug already exists in this project',
        );
      }
      throw error;
    }
  }

  async list(orgId: string, projectId: string) {
    await this.assertProjectInOrg(orgId, projectId);
    const rows = await this.prisma.upstream.findMany({
      where: { projectId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toPublicDto(row));
  }

  async get(orgId: string, projectId: string, upstreamId: string) {
    await this.assertProjectInOrg(orgId, projectId);
    const upstream = await this.prisma.upstream.findFirst({
      where: { id: upstreamId, projectId },
    });
    if (!upstream) {
      throw new NotFoundException('Upstream not found');
    }
    return this.toPublicDto(upstream);
  }

  async update(
    orgId: string,
    projectId: string,
    upstreamId: string,
    userId: string,
    dto: UpdateUpstreamDto,
    actorRole: OrgRole,
  ) {
    await this.requireUpstream(orgId, projectId, upstreamId);

    if (dto.bearerToken && dto.clearBearerAuth) {
      throw new BadRequestException(
        'Provide either bearerToken or clearBearerAuth, not both',
      );
    }
    if (dto.bearerToken || dto.clearBearerAuth) {
      this.assertCanManageAuth(actorRole);
    }

    if (dto.baseUrl) {
      await this.assertSafeBaseUrl(dto.baseUrl);
    }

    let slug: string | undefined;
    if (dto.slug) {
      slug = slugify(dto.slug);
      if (!slug) {
        throw new BadRequestException('Invalid upstream slug');
      }
      const clash = await this.prisma.upstream.findFirst({
        where: {
          projectId,
          slug,
          NOT: { id: upstreamId },
        },
        select: { id: true },
      });
      if (clash) {
        throw new ConflictException(
          'Upstream slug already exists in this project',
        );
      }
    }

    const authUpdate = dto.clearBearerAuth
      ? {
          authMethod: UpstreamAuthMethod.NONE,
          authSecretEnc: null,
          authSecretHint: null,
        }
      : dto.bearerToken
        ? this.encryptBearerToken(dto.bearerToken)
        : {};

    try {
      const updated = await this.prisma.upstream.update({
        where: { id: upstreamId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(slug ? { slug } : {}),
          ...(dto.baseUrl
            ? { baseUrl: this.normalizeBaseUrl(dto.baseUrl) }
            : {}),
          ...(dto.connectTimeoutMs !== undefined
            ? { connectTimeoutMs: dto.connectTimeoutMs }
            : {}),
          ...(dto.metadata !== undefined
            ? { metadata: this.toJsonInput(dto.metadata) }
            : {}),
          ...authUpdate,
        },
      });

      await this.auditService.write({
        action: 'UPSTREAM_UPDATED',
        organizationId: orgId,
        actorUserId: userId,
        entityType: 'Upstream',
        entityId: upstreamId,
        metadata: {
          name: updated.name,
          slug: updated.slug,
          authMethod: updated.authMethod,
          authCleared: dto.clearBearerAuth === true,
          authRotated: Boolean(dto.bearerToken),
        },
      });

      return this.toPublicDto(updated);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Upstream slug already exists in this project',
        );
      }
      throw error;
    }
  }

  async activate(
    orgId: string,
    projectId: string,
    upstreamId: string,
    userId: string,
  ) {
    await this.requireUpstream(orgId, projectId, upstreamId);
    const updated = await this.prisma.upstream.update({
      where: { id: upstreamId },
      data: { status: UpstreamStatus.ACTIVE },
    });
    await this.auditService.write({
      action: 'UPSTREAM_ACTIVATED',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'Upstream',
      entityId: upstreamId,
    });
    return this.toPublicDto(updated);
  }

  async deactivate(
    orgId: string,
    projectId: string,
    upstreamId: string,
    userId: string,
  ) {
    await this.requireUpstream(orgId, projectId, upstreamId);
    const updated = await this.prisma.upstream.update({
      where: { id: upstreamId },
      data: { status: UpstreamStatus.INACTIVE },
    });
    await this.auditService.write({
      action: 'UPSTREAM_DEACTIVATED',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'Upstream',
      entityId: upstreamId,
    });
    return this.toPublicDto(updated);
  }

  async remove(
    orgId: string,
    projectId: string,
    upstreamId: string,
    userId: string,
  ) {
    const upstream = await this.requireUpstream(orgId, projectId, upstreamId);
    await this.prisma.upstream.delete({ where: { id: upstreamId } });
    await this.auditService.write({
      action: 'UPSTREAM_DELETED',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'Upstream',
      entityId: upstreamId,
      metadata: { name: upstream.name, slug: upstream.slug },
    });
    return { message: 'Upstream deleted' };
  }

  toPublicDto(row: Upstream): UpstreamPublicDto {
    const metadata =
      row.metadata &&
      typeof row.metadata === 'object' &&
      !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : null;
    return {
      id: row.id,
      projectId: row.projectId,
      name: row.name,
      slug: row.slug,
      baseUrl: row.baseUrl,
      status: row.status,
      connectTimeoutMs: row.connectTimeoutMs,
      authMethod: row.authMethod,
      authConfigured:
        row.authMethod === UpstreamAuthMethod.BEARER &&
        Boolean(row.authSecretEnc),
      authSecretHint: row.authSecretHint ?? null,
      healthStatus: row.healthStatus,
      lastHealthCheckAt: row.lastHealthCheckAt,
      lastHealthSuccessAt: row.lastHealthSuccessAt,
      lastHealthFailureAt: row.lastHealthFailureAt,
      lastHealthLatencyMs: row.lastHealthLatencyMs,
      lastHealthStatusCode: row.lastHealthStatusCode,
      lastHealthError: row.lastHealthError,
      metadata,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private encryptBearerToken(rawToken: string): {
    authMethod: UpstreamAuthMethod;
    authSecretEnc: string;
    authSecretHint: string;
  } {
    const token = this.normalizeBearerToken(rawToken);
    const keyRaw = this.config.get<string>('encryption.key');
    if (!isEncryptionKeyConfigured(keyRaw)) {
      throw new ServiceUnavailableException(
        'ENCRYPTION_KEY is not configured. Generate a 32-byte key (base64 or 64-char hex) before configuring upstream authentication.',
      );
    }
    try {
      const key = parseEncryptionKey(keyRaw);
      return {
        authMethod: UpstreamAuthMethod.BEARER,
        authSecretEnc: encryptSecret(token, key),
        authSecretHint: signingSecretHint(token),
      };
    } catch (error) {
      if (error instanceof SecretBoxError) {
        throw new ServiceUnavailableException(
          'ENCRYPTION_KEY is invalid. Use a 32-byte key (base64 or 64-char hex).',
        );
      }
      throw error;
    }
  }

  private normalizeBearerToken(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) {
      throw new BadRequestException('Bearer token cannot be empty');
    }
    return trimmed.replace(/^Bearer\s+/i, '').trim() || trimmed;
  }

  private assertCanManageAuth(actorRole: OrgRole) {
    if (actorRole !== OrgRole.OWNER && actorRole !== OrgRole.ADMIN) {
      throw new ForbiddenException(
        'Only organization owners and admins can manage upstream authentication',
      );
    }
  }

  private async allocateSlug(projectId: string, seed: string) {
    const base = slugify(seed) || 'upstream';
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = attempt === 0 ? base : uniqueSlug(base);
      const existing = await this.prisma.upstream.findFirst({
        where: { projectId, slug: candidate },
        select: { id: true },
      });
      if (!existing) {
        return candidate;
      }
    }
    throw new ConflictException('Unable to allocate a unique upstream slug');
  }

  private async assertSafeBaseUrl(baseUrl: string) {
    const allowLoopback =
      this.config.get<boolean>('gateway.allowLoopback') === true;
    try {
      await assertSafeUpstreamUrl(baseUrl, { allowLoopback });
    } catch (error) {
      if (error instanceof UnsafeUpstreamUrlError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  private normalizeBaseUrl(baseUrl: string) {
    const url = new URL(baseUrl);
    url.hash = '';
    return url.toString().replace(/\/$/, '') || url.origin;
  }

  private toJsonInput(
    value: Record<string, unknown> | null | undefined,
  ): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined {
    if (value === undefined) return undefined;
    if (value === null) return Prisma.JsonNull;
    return value as Prisma.InputJsonValue;
  }

  private async assertProjectInOrg(orgId: string, projectId: string) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId: orgId },
      select: { id: true },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }
  }

  private async requireUpstream(
    orgId: string,
    projectId: string,
    upstreamId: string,
  ): Promise<Upstream> {
    await this.assertProjectInOrg(orgId, projectId);
    const upstream = await this.prisma.upstream.findFirst({
      where: { id: upstreamId, projectId },
    });
    if (!upstream) {
      throw new NotFoundException('Upstream not found');
    }
    return upstream;
  }
}
