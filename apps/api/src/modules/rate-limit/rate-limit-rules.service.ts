import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PolicyStatus, RateLimitRuleScope } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { isAdvancedRateLimitSchemaReady } from './advanced-schema';
import { CreateRateLimitRuleDto } from './dto/create-rate-limit-rule.dto';

@Injectable()
export class RateLimitRulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async create(
    orgId: string,
    projectId: string,
    userId: string,
    dto: CreateRateLimitRuleDto,
  ) {
    await this.assertProjectInOrg(orgId, projectId);
    await this.assertAdvancedReady();
    this.validateRule(dto);

    if (dto.policyId) {
      const policy = await this.prisma.rateLimitPolicy.findFirst({
        where: { id: dto.policyId, projectId },
        select: { id: true },
      });
      if (!policy) {
        throw new NotFoundException('Policy not found');
      }
    }

    const rule = await this.prisma.rateLimitRule.create({
      data: {
        projectId,
        policyId: dto.policyId ?? null,
        name: dto.name.trim(),
        priority: dto.priority ?? 100,
        scope: dto.scope,
        matchMethod: dto.matchMethod?.trim().toUpperCase() || null,
        matchPathPrefix: dto.matchPathPrefix?.trim() || null,
        limit: dto.limit,
        windowSeconds: dto.windowSeconds,
        status: PolicyStatus.ACTIVE,
      },
    });

    await this.auditService.write({
      action: 'RATE_LIMIT_RULE_CREATED',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'RateLimitRule',
      entityId: rule.id,
      metadata: { scope: rule.scope, name: rule.name },
    });

    return rule;
  }

  async list(orgId: string, projectId: string) {
    await this.assertProjectInOrg(orgId, projectId);
    await this.assertAdvancedReady();
    return this.prisma.rateLimitRule.findMany({
      where: { projectId },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async remove(
    orgId: string,
    projectId: string,
    ruleId: string,
    userId: string,
  ) {
    await this.assertProjectInOrg(orgId, projectId);
    await this.assertAdvancedReady();
    const rule = await this.prisma.rateLimitRule.findFirst({
      where: { id: ruleId, projectId },
    });
    if (!rule) {
      throw new NotFoundException('Rate limit rule not found');
    }
    await this.prisma.rateLimitRule.delete({ where: { id: ruleId } });
    await this.auditService.write({
      action: 'RATE_LIMIT_RULE_DELETED',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'RateLimitRule',
      entityId: ruleId,
      metadata: { name: rule.name },
    });
    return { message: 'Rate limit rule deleted' };
  }

  private validateRule(dto: CreateRateLimitRuleDto) {
    if (dto.scope === RateLimitRuleScope.ENDPOINT && !dto.matchPathPrefix) {
      throw new BadRequestException(
        'ENDPOINT rules should include matchPathPrefix to avoid unintended project-wide counters',
      );
    }
    if (dto.matchMethod && !/^[A-Z]+$/.test(dto.matchMethod.trim().toUpperCase())) {
      throw new BadRequestException('matchMethod must be an HTTP method name');
    }
  }

  private async assertAdvancedReady() {
    const ready = await isAdvancedRateLimitSchemaReady(this.prisma);
    if (!ready) {
      throw new BadRequestException(
        'Advanced rate-limit rules require migration 20260322070000_advanced_rate_limiting',
      );
    }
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
