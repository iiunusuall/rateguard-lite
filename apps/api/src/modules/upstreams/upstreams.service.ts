import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, UpstreamStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { slugify, uniqueSlug } from '../../common/utils/slug.util';
import {
  UnsafeUpstreamUrlError,
  assertSafeUpstreamUrl,
} from '../gateway/ssrf.util';
import { CreateUpstreamDto } from './dto/create-upstream.dto';
import { UpdateUpstreamDto } from './dto/update-upstream.dto';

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
  ) {
    await this.assertProjectInOrg(orgId, projectId);
    await this.assertSafeBaseUrl(dto.baseUrl);

    const slug = await this.allocateSlug(projectId, dto.slug ?? dto.name);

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
        },
      });

      await this.auditService.write({
        action: 'UPSTREAM_CREATED',
        organizationId: orgId,
        actorUserId: userId,
        entityType: 'Upstream',
        entityId: upstream.id,
        metadata: { name: upstream.name, slug: upstream.slug },
      });

      return upstream;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Upstream slug already exists in this project');
      }
      throw error;
    }
  }

  async list(orgId: string, projectId: string) {
    await this.assertProjectInOrg(orgId, projectId);
    return this.prisma.upstream.findMany({
      where: { projectId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async get(orgId: string, projectId: string, upstreamId: string) {
    await this.assertProjectInOrg(orgId, projectId);
    const upstream = await this.prisma.upstream.findFirst({
      where: { id: upstreamId, projectId },
    });
    if (!upstream) {
      throw new NotFoundException('Upstream not found');
    }
    return upstream;
  }

  async update(
    orgId: string,
    projectId: string,
    upstreamId: string,
    userId: string,
    dto: UpdateUpstreamDto,
  ) {
    await this.get(orgId, projectId, upstreamId);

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
        throw new ConflictException('Upstream slug already exists in this project');
      }
    }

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
        },
      });

      await this.auditService.write({
        action: 'UPSTREAM_UPDATED',
        organizationId: orgId,
        actorUserId: userId,
        entityType: 'Upstream',
        entityId: upstreamId,
        metadata: { name: updated.name, slug: updated.slug },
      });

      return updated;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Upstream slug already exists in this project');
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
    await this.get(orgId, projectId, upstreamId);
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
    return updated;
  }

  async deactivate(
    orgId: string,
    projectId: string,
    upstreamId: string,
    userId: string,
  ) {
    await this.get(orgId, projectId, upstreamId);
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
    return updated;
  }

  async remove(
    orgId: string,
    projectId: string,
    upstreamId: string,
    userId: string,
  ) {
    const upstream = await this.get(orgId, projectId, upstreamId);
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
}
