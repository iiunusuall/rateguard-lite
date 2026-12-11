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
import { SimulatePolicyDto } from './dto/simulate-policy.dto';
import {
  isAdvancedRateLimitSchemaReady,
  policySelect,
} from '../rate-limit/advanced-schema';
import type { ExtraWindowDto } from '../rate-limit/dto/extra-window.dto';
import {
  simulatePolicyEvaluation,
  type SimulatePolicyInput,
  type SimulateRuleInput,
} from './policy-simulate.util';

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

    let policy;
    try {
      policy = await this.prisma.$transaction(async (tx) => {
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
    } catch (error: unknown) {
      this.rethrowDefaultPolicyUniqueConflict(error);
    }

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

  /**
   * Policy Studio dry-run: resolve windows for a draft (and optional saved policy
   * rules) without Redis increments or persistence.
   */
  async simulate(orgId: string, projectId: string, dto: SimulatePolicyDto) {
    await this.assertProjectInOrg(orgId, projectId);

    let policyDraft: SimulatePolicyInput | null = dto.policy
      ? {
          name: dto.policy.name,
          description: dto.policy.description ?? null,
          status: dto.policy.status,
          shortLimit: dto.policy.shortLimit,
          shortWindowSeconds: dto.policy.shortWindowSeconds,
          longLimit: dto.policy.longLimit,
          longWindowSeconds: dto.policy.longWindowSeconds,
          extraWindows: dto.policy.extraWindows ?? null,
          burstLimit: dto.policy.burstLimit ?? null,
          burstWindowSeconds: dto.policy.burstWindowSeconds ?? null,
          quotaLimit: dto.policy.quotaLimit ?? null,
          quotaPeriodSeconds: dto.policy.quotaPeriodSeconds ?? null,
        }
      : null;

    const rules: SimulateRuleInput[] = [];

    if (dto.policyId) {
      const saved = await this.get(orgId, projectId, dto.policyId);
      if (!policyDraft) {
        policyDraft = {
          name: saved.name,
          description: saved.description,
          status: saved.status as 'ACTIVE' | 'INACTIVE',
          shortLimit: saved.shortLimit,
          shortWindowSeconds: saved.shortWindowSeconds,
          longLimit: saved.longLimit,
          longWindowSeconds: saved.longWindowSeconds,
          extraWindows:
            'extraWindows' in saved
              ? ((saved as { extraWindows?: unknown }).extraWindows as SimulatePolicyInput['extraWindows'])
              : null,
          burstLimit:
            'burstLimit' in saved
              ? ((saved as { burstLimit?: number | null }).burstLimit ?? null)
              : null,
          burstWindowSeconds:
            'burstWindowSeconds' in saved
              ? ((saved as { burstWindowSeconds?: number | null })
                  .burstWindowSeconds ?? null)
              : null,
          quotaLimit:
            'quotaLimit' in saved
              ? ((saved as { quotaLimit?: number | null }).quotaLimit ?? null)
              : null,
          quotaPeriodSeconds:
            'quotaPeriodSeconds' in saved
              ? ((saved as { quotaPeriodSeconds?: number | null })
                  .quotaPeriodSeconds ?? null)
              : null,
        };
      }

      const advanced = await isAdvancedRateLimitSchemaReady(this.prisma);
      if (advanced) {
        try {
          const persisted = await this.prisma.rateLimitRule.findMany({
            where: {
              projectId,
              status: PolicyStatus.ACTIVE,
              OR: [{ policyId: null }, { policyId: dto.policyId }],
            },
            orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
          });
          for (const rule of persisted) {
            rules.push({
              id: rule.id,
              name: rule.name,
              priority: rule.priority,
              scope: rule.scope,
              matchMethod: rule.matchMethod,
              matchPathPrefix: rule.matchPathPrefix,
              limit: rule.limit,
              windowSeconds: rule.windowSeconds,
              status: rule.status as 'ACTIVE' | 'INACTIVE',
            });
          }
        } catch {
          // Rules table may be unavailable; continue with draft-only rules.
        }
      }
    }

    if (!policyDraft) {
      throw new BadRequestException(
        'Provide policy draft fields and/or policyId for simulation',
      );
    }

    this.assertWindowOrdering(
      policyDraft.shortWindowSeconds,
      policyDraft.longWindowSeconds,
    );
    this.assertAdvancedPairing({
      burstLimit: policyDraft.burstLimit ?? undefined,
      burstWindowSeconds: policyDraft.burstWindowSeconds ?? undefined,
      quotaLimit: policyDraft.quotaLimit ?? undefined,
      quotaPeriodSeconds: policyDraft.quotaPeriodSeconds ?? undefined,
      extraWindows: policyDraft.extraWindows ?? undefined,
    });

    if (dto.rules?.length) {
      for (const rule of dto.rules) {
        if (rule.scope === 'ENDPOINT' && !rule.matchPathPrefix) {
          // Allowed (project-wide endpoint scope) — mirror rules service optional path.
        }
        rules.push({
          id: rule.id,
          name: rule.name,
          priority: rule.priority,
          scope: rule.scope,
          matchMethod: rule.matchMethod,
          matchPathPrefix: rule.matchPathPrefix,
          limit: rule.limit,
          windowSeconds: rule.windowSeconds,
          status: rule.status,
        });
      }
    }

    return simulatePolicyEvaluation(policyDraft, rules, {
      method: dto.sample.method,
      path: dto.sample.path,
      clientIp: dto.sample.clientIp,
      apiKeyId: dto.sample.apiKeyId,
      userId: dto.sample.userId,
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
    try {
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
    } catch (error: unknown) {
      this.rethrowDefaultPolicyUniqueConflict(error);
    }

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

  private rethrowDefaultPolicyUniqueConflict(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'Another default policy already exists for this project. Retry or set the default explicitly.',
      );
    }
    throw error;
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
