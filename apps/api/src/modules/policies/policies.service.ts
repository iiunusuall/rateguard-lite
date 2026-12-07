import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PolicyStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreatePolicyDto } from './dto/create-policy.dto';
import { UpdatePolicyDto } from './dto/update-policy.dto';
import {
  isAdvancedRateLimitSchemaReady,
  policySelect,
} from '../rate-limit/advanced-schema';
import type { ExtraWindowDto } from '../rate-limit/dto/extra-window.dto';

@Injectable()
export class PoliciesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async create(orgId: string, projectId: string, userId: string, dto: CreatePolicyDto) {
    await this.assertProjectInOrg(orgId, projectId);
    this.assertWindowOrdering(dto.shortWindowSeconds, dto.longWindowSeconds);
    this.assertAdvancedPairing(dto);

    const makeDefault = dto.isDefault === true;
    const advanced = await isAdvancedRateLimitSchemaReady(this.prisma);
    if (!advanced && this.hasAdvancedFields(dto)) {
      throw new BadRequestException(
        'Advanced rate-limit fields require migration 20260322070000_advanced_rate_limiting',
      );
    }

    const policy = await this.prisma.$transaction(async (tx) => {
      if (makeDefault) {
        await tx.rateLimitPolicy.updateMany({
          where: { projectId, isDefault: true },
          data: { isDefault: false },
        });
      }

      const existingDefault = await tx.rateLimitPolicy.findFirst({
        where: { projectId, isDefault: true },
        select: { id: true },
      });

      return tx.rateLimitPolicy.create({
        data: {
          projectId,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          shortLimit: dto.shortLimit,
          shortWindowSeconds: dto.shortWindowSeconds,
          longLimit: dto.longLimit,
          longWindowSeconds: dto.longWindowSeconds,
          status: PolicyStatus.ACTIVE,
          isDefault: makeDefault || !existingDefault,
          ...(advanced
            ? {
                extraWindows: this.toExtraWindowsJson(dto.extraWindows),
                burstLimit: dto.burstLimit ?? null,
                burstWindowSeconds: dto.burstWindowSeconds ?? null,
                quotaLimit: dto.quotaLimit ?? null,
                quotaPeriodSeconds: dto.quotaPeriodSeconds ?? null,
              }
            : {}),
        },
        select: policySelect(advanced),
      });
    });

    await this.auditService.write({
      action: 'POLICY_CREATED',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'RateLimitPolicy',
      entityId: policy.id,
      metadata: {
        name: policy.name,
        shortLimit: policy.shortLimit,
        longLimit: policy.longLimit,
      },
    });

    return policy;
  }

  async list(orgId: string, projectId: string) {
    await this.assertProjectInOrg(orgId, projectId);
    const advanced = await isAdvancedRateLimitSchemaReady(this.prisma);
    return this.prisma.rateLimitPolicy.findMany({
      where: { projectId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      select: policySelect(advanced),
    });
  }

  async get(orgId: string, projectId: string, policyId: string) {
    await this.assertProjectInOrg(orgId, projectId);
    const advanced = await isAdvancedRateLimitSchemaReady(this.prisma);
    const policy = await this.prisma.rateLimitPolicy.findFirst({
      where: { id: policyId, projectId },
      select: policySelect(advanced),
    });
    if (!policy) {
      throw new NotFoundException('Policy not found');
    }
    return policy;
  }

  async update(
    orgId: string,
    projectId: string,
    policyId: string,
    userId: string,
    dto: UpdatePolicyDto,
  ) {
    const existing = await this.get(orgId, projectId, policyId);
    const shortWindow = dto.shortWindowSeconds ?? existing.shortWindowSeconds;
    const longWindow = dto.longWindowSeconds ?? existing.longWindowSeconds;
    this.assertWindowOrdering(shortWindow, longWindow);
    this.assertAdvancedPairing(dto);

    const advanced = await isAdvancedRateLimitSchemaReady(this.prisma);
    if (!advanced && this.hasAdvancedFields(dto)) {
      throw new BadRequestException(
        'Advanced rate-limit fields require migration 20260322070000_advanced_rate_limiting',
      );
    }

    const updated = await this.prisma.rateLimitPolicy.update({
      where: { id: policyId },
      data: {
        name: dto.name?.trim(),
        description:
          dto.description === undefined
            ? undefined
            : dto.description === null
              ? null
              : dto.description.trim() || null,
        shortLimit: dto.shortLimit,
        shortWindowSeconds: dto.shortWindowSeconds,
        longLimit: dto.longLimit,
        longWindowSeconds: dto.longWindowSeconds,
        ...(advanced
          ? {
              extraWindows:
                dto.extraWindows === undefined
                  ? undefined
                  : this.toExtraWindowsJson(dto.extraWindows),
              burstLimit:
                dto.burstLimit === undefined ? undefined : dto.burstLimit,
              burstWindowSeconds:
                dto.burstWindowSeconds === undefined
                  ? undefined
                  : dto.burstWindowSeconds,
              quotaLimit:
                dto.quotaLimit === undefined ? undefined : dto.quotaLimit,
              quotaPeriodSeconds:
                dto.quotaPeriodSeconds === undefined
                  ? undefined
                  : dto.quotaPeriodSeconds,
            }
          : {}),
      },
      select: policySelect(advanced),
    });

    // Keep legacy columns in sync for keys bound to this policy.
    await this.prisma.apiKey.updateMany({
      where: { policyId },
      data: {
        requestsPerMinute: updated.shortLimit,
        requestsPerDay: updated.longLimit,
      },
    });

    await this.auditService.write({
      action: 'POLICY_UPDATED',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'RateLimitPolicy',
      entityId: policyId,
      metadata: { name: updated.name },
    });

    return updated;
  }

  async activate(orgId: string, projectId: string, policyId: string, userId: string) {
    await this.get(orgId, projectId, policyId);
    const advanced = await isAdvancedRateLimitSchemaReady(this.prisma);
    const updated = await this.prisma.rateLimitPolicy.update({
      where: { id: policyId },
      data: { status: PolicyStatus.ACTIVE },
      select: policySelect(advanced),
    });
    await this.auditService.write({
      action: 'POLICY_ACTIVATED',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'RateLimitPolicy',
      entityId: policyId,
    });
    return updated;
  }

  async deactivate(
    orgId: string,
    projectId: string,
    policyId: string,
    userId: string,
  ) {
    const policy = await this.get(orgId, projectId, policyId);
    if (policy.isDefault) {
      throw new BadRequestException(
        'Cannot deactivate the default policy. Set another default first.',
      );
    }
    const advanced = await isAdvancedRateLimitSchemaReady(this.prisma);
    const updated = await this.prisma.rateLimitPolicy.update({
      where: { id: policyId },
      data: { status: PolicyStatus.INACTIVE },
      select: policySelect(advanced),
    });
    await this.auditService.write({
      action: 'POLICY_DEACTIVATED',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'RateLimitPolicy',
      entityId: policyId,
    });
    return updated;
  }

  async setDefault(
    orgId: string,
    projectId: string,
    policyId: string,
    userId: string,
  ) {
    const policy = await this.get(orgId, projectId, policyId);
    if (policy.status !== PolicyStatus.ACTIVE) {
      throw new BadRequestException('Only ACTIVE policies can be set as default');
    }

    const advanced = await isAdvancedRateLimitSchemaReady(this.prisma);
    await this.prisma.$transaction(async (tx) => {
      await tx.rateLimitPolicy.updateMany({
        where: { projectId, isDefault: true },
        data: { isDefault: false },
      });
      await tx.rateLimitPolicy.update({
        where: { id: policyId },
        data: { isDefault: true },
        select: policySelect(advanced),
      });
    });

    await this.auditService.write({
      action: 'POLICY_SET_DEFAULT',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'RateLimitPolicy',
      entityId: policyId,
    });

    return this.get(orgId, projectId, policyId);
  }

  async remove(orgId: string, projectId: string, policyId: string, userId: string) {
    const policy = await this.get(orgId, projectId, policyId);
    if (policy.isDefault) {
      throw new BadRequestException(
        'Cannot delete the default policy. Set another default first.',
      );
    }

    const boundKeys = await this.prisma.apiKey.count({ where: { policyId } });
    if (boundKeys > 0) {
      throw new ConflictException(
        `Policy is assigned to ${boundKeys} API key(s). Reassign or clear bindings first.`,
      );
    }

    await this.prisma.rateLimitPolicy.delete({ where: { id: policyId } });
    await this.auditService.write({
      action: 'POLICY_DELETED',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'RateLimitPolicy',
      entityId: policyId,
      metadata: { name: policy.name },
    });

    return { message: 'Policy deleted' };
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

  private assertWindowOrdering(shortWindow: number, longWindow: number) {
    if (longWindow < shortWindow) {
      throw new BadRequestException(
        'longWindowSeconds must be greater than or equal to shortWindowSeconds',
      );
    }
  }

  private hasAdvancedFields(
    dto: CreatePolicyDto | UpdatePolicyDto,
  ): boolean {
    return (
      dto.extraWindows !== undefined ||
      dto.burstLimit !== undefined ||
      dto.burstWindowSeconds !== undefined ||
      dto.quotaLimit !== undefined ||
      dto.quotaPeriodSeconds !== undefined
    );
  }

  private assertAdvancedPairing(dto: CreatePolicyDto | UpdatePolicyDto) {
    const hasBurstLimit = dto.burstLimit != null;
    const hasBurstWindow = dto.burstWindowSeconds != null;
    if (hasBurstLimit !== hasBurstWindow) {
      throw new BadRequestException(
        'burstLimit and burstWindowSeconds must be set together',
      );
    }
    const hasQuotaLimit = dto.quotaLimit != null;
    const hasQuotaPeriod = dto.quotaPeriodSeconds != null;
    if (hasQuotaLimit !== hasQuotaPeriod) {
      throw new BadRequestException(
        'quotaLimit and quotaPeriodSeconds must be set together',
      );
    }
    if (dto.extraWindows && dto.extraWindows.length > 8) {
      throw new BadRequestException('At most 8 extraWindows are allowed');
    }
  }

  private toExtraWindowsJson(
    windows: ExtraWindowDto[] | null | undefined,
  ): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined {
    if (windows === undefined) {
      return undefined;
    }
    if (windows === null || windows.length === 0) {
      return Prisma.JsonNull;
    }
    return windows.map((w) => ({
      name: w.name?.trim() || undefined,
      limit: w.limit,
      windowSeconds: w.windowSeconds,
    }));
  }
}
