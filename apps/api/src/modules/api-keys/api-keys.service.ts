import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  ApiKey,
  ApiKeyStatus,
  OrgRole,
  PolicyStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateApiKeyDto } from './dto/create-api-key.dto';
import { UpdateApiKeyDto } from './dto/update-api-key.dto';
import { generateRawApiKey, hashApiKey } from './api-key.util';
import {
  DEFAULT_LONG_LIMIT,
  DEFAULT_LONG_WINDOW_SECONDS,
  DEFAULT_SHORT_LIMIT,
  DEFAULT_SHORT_WINDOW_SECONDS,
} from '../policies/policy.defaults';
import {
  API_KEY_SELECT_WITHOUT_POLICY,
  isMissingPolicySchemaError,
  isPolicySchemaReady,
  withNullPolicyId,
} from '../policies/policy-schema';

type PublicApiKey = Omit<ApiKey, 'keyHash'>;

const LAST_USED_THROTTLE_MS = 60_000;
const KEY_MUTATION_ROLES: OrgRole[] = [
  OrgRole.OWNER,
  OrgRole.ADMIN,
  OrgRole.MEMBER,
];

@Injectable()
export class ApiKeysService {
  private readonly logger = new Logger(ApiKeysService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async createForProject(
    userId: string,
    orgId: string,
    projectId: string,
    dto: CreateApiKeyDto,
  ) {
    const project = await this.requireProjectMembership(
      userId,
      orgId,
      projectId,
      KEY_MUTATION_ROLES,
    );

    const { rawKey, keyPrefix } = generateRawApiKey();
    const keyHash = hashApiKey(rawKey);
    const schemaReady = await isPolicySchemaReady(this.prisma);

    const policy = schemaReady
      ? await this.resolvePolicyForCreate(
          projectId,
          dto.policyId,
          dto.requestsPerMinute,
          dto.requestsPerDay,
        )
      : null;

    if (!schemaReady && dto.policyId) {
      throw new NotFoundException(
        'Rate limit policies are unavailable until the Phase 2 migration is applied',
      );
    }

    const apiKey = schemaReady
      ? await this.prisma.apiKey.create({
          data: {
            userId,
            projectId,
            ...(policy?.id ? { policyId: policy.id } : {}),
            name: dto.name,
            keyPrefix,
            keyHash,
            requestsPerMinute:
              dto.requestsPerMinute ??
              policy?.shortLimit ??
              DEFAULT_SHORT_LIMIT,
            requestsPerDay:
              dto.requestsPerDay ?? policy?.longLimit ?? DEFAULT_LONG_LIMIT,
            expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
          },
        })
      : withNullPolicyId(
          await this.prisma.apiKey.create({
            data: {
              userId,
              projectId,
              name: dto.name,
              keyPrefix,
              keyHash,
              requestsPerMinute: dto.requestsPerMinute ?? DEFAULT_SHORT_LIMIT,
              requestsPerDay: dto.requestsPerDay ?? DEFAULT_LONG_LIMIT,
              expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
            },
            select: API_KEY_SELECT_WITHOUT_POLICY,
          }),
        );

    await this.writeKeyAudit(apiKey.id, 'CREATED', {
      name: apiKey.name,
      policyId: apiKey.policyId,
    });
    await this.auditService.write({
      action: 'API_KEY_CREATED',
      organizationId: project.organizationId,
      actorUserId: userId,
      entityType: 'ApiKey',
      entityId: apiKey.id,
      metadata: { name: apiKey.name, projectId, policyId: apiKey.policyId },
    });

    return {
      ...this.toPublic(apiKey),
      rawKey,
    };
  }

  /** @deprecated Prefer createForProject — kept for transitional clients. */
  async create(userId: string, dto: CreateApiKeyDto) {
    const project = await this.findDefaultProjectForUser(userId);
    return this.createForProject(
      userId,
      project.organizationId,
      project.id,
      dto,
    );
  }

  async listForProject(userId: string, orgId: string, projectId: string) {
    await this.requireProjectMembership(userId, orgId, projectId);
    const keys = await this.findManyApiKeys({ projectId });
    return keys.map((key) => this.toPublic(key));
  }

  async list(userId: string): Promise<PublicApiKey[]> {
    const keys = await this.findManyApiKeys({
      project: {
        organization: {
          memberships: { some: { userId } },
        },
      },
    });
    return keys.map((key) => this.toPublic(key));
  }

  async getInProject(
    userId: string,
    orgId: string,
    projectId: string,
    id: string,
  ): Promise<PublicApiKey> {
    const apiKey = await this.findInProjectOrFail(userId, orgId, projectId, id);
    return this.toPublic(apiKey);
  }

  async getOwned(userId: string, id: string): Promise<PublicApiKey> {
    const apiKey = await this.findAccessibleOrFail(userId, id);
    return this.toPublic(apiKey);
  }

  async updateInProject(
    userId: string,
    orgId: string,
    projectId: string,
    id: string,
    dto: UpdateApiKeyDto,
  ) {
    await this.findInProjectOrFail(
      userId,
      orgId,
      projectId,
      id,
      KEY_MUTATION_ROLES,
    );
    const schemaReady = await isPolicySchemaReady(this.prisma);

    let policyPatch: {
      policyId?: string | null;
      requestsPerMinute?: number;
      requestsPerDay?: number;
    } = {};

    if (dto.policyId !== undefined) {
      if (!schemaReady) {
        throw new NotFoundException(
          'Rate limit policies are unavailable until the Phase 2 migration is applied',
        );
      }
      if (dto.policyId === null) {
        policyPatch = { policyId: null };
      } else {
        const policy = await this.prisma.rateLimitPolicy.findFirst({
          where: {
            id: dto.policyId,
            projectId,
            status: PolicyStatus.ACTIVE,
          },
          select: { id: true, shortLimit: true, longLimit: true },
        });
        if (!policy) {
          throw new NotFoundException(
            'Active policy not found in this project',
          );
        }
        policyPatch = {
          policyId: policy.id,
          requestsPerMinute: dto.requestsPerMinute ?? policy.shortLimit,
          requestsPerDay: dto.requestsPerDay ?? policy.longLimit,
        };
      }
    }

    const data = {
      name: dto.name,
      requestsPerMinute: dto.requestsPerMinute ?? policyPatch.requestsPerMinute,
      requestsPerDay: dto.requestsPerDay ?? policyPatch.requestsPerDay,
      ...(schemaReady && dto.policyId !== undefined
        ? { policyId: policyPatch.policyId }
        : {}),
    };

    const updated = schemaReady
      ? await this.prisma.apiKey.update({ where: { id }, data })
      : withNullPolicyId(
          await this.prisma.apiKey.update({
            where: { id },
            data,
            select: API_KEY_SELECT_WITHOUT_POLICY,
          }),
        );

    return this.toPublic(updated);
  }

  async update(userId: string, id: string, dto: UpdateApiKeyDto) {
    const apiKey = await this.findAccessibleOrFail(
      userId,
      id,
      KEY_MUTATION_ROLES,
    );
    const orgId = await this.organizationIdForProject(apiKey.projectId);
    return this.updateInProject(userId, orgId, apiKey.projectId, id, dto);
  }

  async revokeInProject(
    userId: string,
    orgId: string,
    projectId: string,
    id: string,
  ) {
    const apiKey = await this.findInProjectOrFail(
      userId,
      orgId,
      projectId,
      id,
      KEY_MUTATION_ROLES,
    );
    if (apiKey.status === ApiKeyStatus.REVOKED) {
      return this.toPublic(apiKey);
    }

    const revoked = await this.updateApiKeyRecord(id, {
      status: ApiKeyStatus.REVOKED,
      revokedAt: new Date(),
    });

    await this.writeKeyAudit(id, 'REVOKED');
    await this.auditService.write({
      action: 'API_KEY_REVOKED',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'ApiKey',
      entityId: id,
    });
    return this.toPublic(revoked);
  }

  async revoke(userId: string, id: string) {
    const apiKey = await this.findAccessibleOrFail(
      userId,
      id,
      KEY_MUTATION_ROLES,
    );
    const orgId = await this.organizationIdForProject(apiKey.projectId);
    return this.revokeInProject(userId, orgId, apiKey.projectId, id);
  }

  async rotateInProject(
    userId: string,
    orgId: string,
    projectId: string,
    id: string,
  ) {
    await this.findInProjectOrFail(
      userId,
      orgId,
      projectId,
      id,
      KEY_MUTATION_ROLES,
    );

    const { rawKey, keyPrefix } = generateRawApiKey();
    const keyHash = hashApiKey(rawKey);

    const rotated = await this.updateApiKeyRecord(id, {
      keyPrefix,
      keyHash,
      status: ApiKeyStatus.ACTIVE,
      revokedAt: null,
    });

    await this.writeKeyAudit(id, 'ROTATED');
    await this.auditService.write({
      action: 'API_KEY_ROTATED',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'ApiKey',
      entityId: id,
    });

    return {
      ...this.toPublic(rotated),
      rawKey,
    };
  }

  async rotate(userId: string, id: string) {
    const apiKey = await this.findAccessibleOrFail(
      userId,
      id,
      KEY_MUTATION_ROLES,
    );
    const orgId = await this.organizationIdForProject(apiKey.projectId);
    return this.rotateInProject(userId, orgId, apiKey.projectId, id);
  }

  async findActiveByRawKey(rawKey: string): Promise<ApiKey | null> {
    const apiKey = await this.findByRawKey(rawKey);
    if (!apiKey) {
      return null;
    }
    if (apiKey.status !== ApiKeyStatus.ACTIVE) {
      return null;
    }
    if (apiKey.expiresAt && apiKey.expiresAt.getTime() < Date.now()) {
      return null;
    }
    return apiKey;
  }

  /** Lookup by raw key hash regardless of active/expired status (for auth analytics). */
  async findByRawKey(rawKey: string): Promise<ApiKey | null> {
    const keyHash = hashApiKey(rawKey);
    return this.findApiKeyByHash(keyHash);
  }

  /**
   * Throttled lastUsedAt write (at most once per 60s) to reduce Postgres load.
   * Fire-and-forget so rate-limited requests are not blocked by the UPDATE.
   */
  touchLastUsed(apiKey: ApiKey): void {
    const now = Date.now();
    if (
      apiKey.lastUsedAt &&
      now - apiKey.lastUsedAt.getTime() < LAST_USED_THROTTLE_MS
    ) {
      return;
    }

    void this.updateApiKeyRecord(apiKey.id, {
      lastUsedAt: new Date(now),
    })
      .then(() => {
        apiKey.lastUsedAt = new Date(now);
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Failed to update lastUsedAt: ${message}`);
      });
  }

  async findOwnedEntity(userId: string, id: string): Promise<ApiKey> {
    return this.findAccessibleOrFail(userId, id);
  }

  private async findManyApiKeys(
    where: Prisma.ApiKeyWhereInput,
  ): Promise<ApiKey[]> {
    const schemaReady = await isPolicySchemaReady(this.prisma);
    if (schemaReady) {
      return this.prisma.apiKey.findMany({
        where,
        orderBy: { createdAt: 'desc' },
      });
    }
    const rows = await this.prisma.apiKey.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      select: API_KEY_SELECT_WITHOUT_POLICY,
    });
    return rows.map((row) => withNullPolicyId(row));
  }

  private async findApiKeyByHash(keyHash: string): Promise<ApiKey | null> {
    const schemaReady = await isPolicySchemaReady(this.prisma);
    if (schemaReady) {
      return this.prisma.apiKey.findUnique({ where: { keyHash } });
    }
    const row = await this.prisma.apiKey.findUnique({
      where: { keyHash },
      select: API_KEY_SELECT_WITHOUT_POLICY,
    });
    return row ? withNullPolicyId(row) : null;
  }

  private async updateApiKeyRecord(
    id: string,
    data: Prisma.ApiKeyUpdateInput,
  ): Promise<ApiKey> {
    const schemaReady = await isPolicySchemaReady(this.prisma);
    if (schemaReady) {
      return this.prisma.apiKey.update({ where: { id }, data });
    }
    return withNullPolicyId(
      await this.prisma.apiKey.update({
        where: { id },
        data,
        select: API_KEY_SELECT_WITHOUT_POLICY,
      }),
    );
  }

  private async resolvePolicyForCreate(
    projectId: string,
    policyId?: string,
    shortOverride?: number,
    longOverride?: number,
  ) {
    try {
      if (policyId) {
        const policy = await this.prisma.rateLimitPolicy.findFirst({
          where: {
            id: policyId,
            projectId,
            status: PolicyStatus.ACTIVE,
          },
          select: {
            id: true,
            shortLimit: true,
            longLimit: true,
            shortWindowSeconds: true,
            longWindowSeconds: true,
          },
        });
        if (!policy) {
          throw new NotFoundException(
            'Active policy not found in this project',
          );
        }
        return policy;
      }

      // Legacy clients that pass per-key RPM/day get a dedicated non-default
      // policy so enforcement still honors those limits after Phase 2.
      if (shortOverride !== undefined || longOverride !== undefined) {
        const shortLimit = shortOverride ?? DEFAULT_SHORT_LIMIT;
        const longLimit = longOverride ?? DEFAULT_LONG_LIMIT;
        return await this.prisma.rateLimitPolicy.create({
          data: {
            projectId,
            name: `Key limits ${shortLimit}/${longLimit}`,
            description:
              'Auto-created from API key requestsPerMinute/requestsPerDay',
            shortLimit,
            shortWindowSeconds: DEFAULT_SHORT_WINDOW_SECONDS,
            longLimit,
            longWindowSeconds: DEFAULT_LONG_WINDOW_SECONDS,
            status: PolicyStatus.ACTIVE,
            isDefault: false,
          },
          select: {
            id: true,
            shortLimit: true,
            longLimit: true,
            shortWindowSeconds: true,
            longWindowSeconds: true,
          },
        });
      }

      return await this.prisma.rateLimitPolicy.findFirst({
        where: {
          projectId,
          isDefault: true,
          status: PolicyStatus.ACTIVE,
        },
        select: {
          id: true,
          shortLimit: true,
          longLimit: true,
          shortWindowSeconds: true,
          longWindowSeconds: true,
        },
      });
    } catch (error: unknown) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      if (isMissingPolicySchemaError(error)) {
        return null;
      }
      this.logger.error(
        `Unexpected policy lookup failure: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw error;
    }
  }

  private async findDefaultProjectForUser(userId: string) {
    const membership = await this.prisma.membership.findFirst({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      include: {
        organization: {
          include: {
            projects: {
              where: { slug: 'default' },
              take: 1,
            },
          },
        },
      },
    });

    const project = membership?.organization.projects[0];
    if (!project) {
      throw new NotFoundException('No default project found for user');
    }
    return project;
  }

  /**
   * Bind route orgId ↔ projectId before membership checks (RG-2026-05).
   * Mismatched or unknown projects return the same NotFound as other modules.
   */
  private async requireProjectMembership(
    userId: string,
    orgId: string,
    projectId: string,
    roles?: OrgRole[],
  ) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId: orgId },
      include: {
        organization: {
          include: {
            memberships: {
              where: { userId },
              take: 1,
            },
          },
        },
      },
    });

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const membership = project.organization.memberships[0];
    if (!membership) {
      throw new ForbiddenException('You are not a member of this organization');
    }

    if (roles && roles.length > 0 && !roles.includes(membership.role)) {
      throw new ForbiddenException('Insufficient organization role');
    }

    return project;
  }

  private async organizationIdForProject(projectId: string): Promise<string> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { organizationId: true },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }
    return project.organizationId;
  }

  private async findInProjectOrFail(
    userId: string,
    orgId: string,
    projectId: string,
    id: string,
    roles?: OrgRole[],
  ): Promise<ApiKey> {
    await this.requireProjectMembership(userId, orgId, projectId, roles);
    const schemaReady = await isPolicySchemaReady(this.prisma);

    if (!schemaReady) {
      const row = await this.prisma.apiKey.findFirst({
        where: { id, projectId },
        select: API_KEY_SELECT_WITHOUT_POLICY,
      });
      if (!row) {
        throw new NotFoundException('API key not found');
      }
      return withNullPolicyId(row);
    }

    const apiKey = await this.prisma.apiKey.findFirst({
      where: { id, projectId },
    });
    if (!apiKey) {
      throw new NotFoundException('API key not found');
    }
    return apiKey;
  }

  private async findAccessibleOrFail(
    userId: string,
    id: string,
    roles?: OrgRole[],
  ): Promise<ApiKey> {
    const schemaReady = await isPolicySchemaReady(this.prisma);

    if (schemaReady) {
      const apiKey = await this.prisma.apiKey.findUnique({
        where: { id },
        include: {
          project: {
            include: {
              organization: {
                include: {
                  memberships: {
                    where: { userId },
                    take: 1,
                  },
                },
              },
            },
          },
        },
      });

      if (!apiKey) {
        throw new NotFoundException('API key not found');
      }

      const membership = apiKey.project.organization.memberships[0];
      if (!membership) {
        throw new ForbiddenException('You do not have access to this API key');
      }

      if (roles && roles.length > 0 && !roles.includes(membership.role)) {
        throw new ForbiddenException('Insufficient organization role');
      }

      return apiKey;
    }

    const row = await this.prisma.apiKey.findUnique({
      where: { id },
      select: {
        ...API_KEY_SELECT_WITHOUT_POLICY,
        project: {
          select: {
            id: true,
            organizationId: true,
            organization: {
              select: {
                id: true,
                memberships: {
                  where: { userId },
                  take: 1,
                },
              },
            },
          },
        },
      },
    });

    if (!row) {
      throw new NotFoundException('API key not found');
    }

    const membership = row.project.organization.memberships[0];
    if (!membership) {
      throw new ForbiddenException('You do not have access to this API key');
    }

    if (roles && roles.length > 0 && !roles.includes(membership.role)) {
      throw new ForbiddenException('Insufficient organization role');
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { project: _project, ...apiKeyFields } = row;
    return withNullPolicyId(apiKeyFields);
  }

  private toPublic(apiKey: ApiKey): PublicApiKey {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { keyHash, ...rest } = apiKey;
    return rest;
  }

  private async writeKeyAudit(
    apiKeyId: string,
    action: string,
    metadata?: Prisma.InputJsonValue,
  ): Promise<void> {
    await this.prisma.apiKeyAuditLog.create({
      data: {
        apiKeyId,
        action,
        metadata,
      },
    });
  }
}
