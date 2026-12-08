import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiKey, ApiKeyStatus } from '@prisma/client';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { RateLimitService } from '../rate-limit/rate-limit.service';
import { PrismaService } from '../../prisma/prisma.service';
import { isAdvancedRateLimitSchemaReady } from '../rate-limit/advanced-schema';
import { RedisService } from '../../redis/redis.service';
import type { WindowUsage } from '../rate-limit/rate-limit.types';

const APPROACHING_RATIO = 0.8;
const CRITICAL_RATIO = 0.95;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
const PEEK_CONCURRENCY = 5;

export type UsageWindowState =
  'normal' | 'approaching' | 'critical' | 'exceeded';

@Injectable()
export class UsageService {
  constructor(
    private readonly apiKeysService: ApiKeysService,
    private readonly rateLimitService: RateLimitService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async getUsage(userId: string, apiKeyId: string) {
    const apiKey = await this.apiKeysService.findOwnedEntity(userId, apiKeyId);
    const advancedSchemaReady = await isAdvancedRateLimitSchemaReady(
      this.prisma,
    );
    const redisAvailable = await this.redis.isHealthy();
    if (!redisAvailable) {
      // Match peek's Redis-unavailable contract: never invent zero usage.
      throw new ServiceUnavailableException(
        'Rate limiting temporarily unavailable. Try again later.',
      );
    }
    const usage = await this.rateLimitService.peek(apiKey);

    return this.toKeyUsageResponse(
      apiKey,
      usage,
      advancedSchemaReady,
      true,
    );
  }

  async getProjectOverview(
    orgId: string,
    projectId: string,
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
  ) {
    await this.assertProjectInOrg(orgId, projectId);
    const currentPage = this.parsePage(page);
    const take = this.parsePageSize(pageSize);
    const skip = (currentPage - 1) * take;

    const advancedSchemaReady = await isAdvancedRateLimitSchemaReady(
      this.prisma,
    );
    const redisAvailable = await this.redis.isHealthy();

    const where = {
      projectId,
      status: { in: [ApiKeyStatus.ACTIVE, ApiKeyStatus.REVOKED] },
    };

    const keySelect = {
      id: true,
      userId: true,
      projectId: true,
      policyId: true,
      name: true,
      keyPrefix: true,
      keyHash: true,
      status: true,
      requestsPerMinute: true,
      requestsPerDay: true,
      expiresAt: true,
      lastUsedAt: true,
      revokedAt: true,
      createdAt: true,
      updatedAt: true,
    } as const;

    const [totalKeys, activeKeysTotal, keysWithBoundPolicy, keys] =
      await Promise.all([
        this.prisma.apiKey.count({ where }),
        this.prisma.apiKey.count({
          where: { projectId, status: ApiKeyStatus.ACTIVE },
        }),
        this.prisma.apiKey.count({
          where: {
            projectId,
            status: ApiKeyStatus.ACTIVE,
            policyId: { not: null },
          },
        }),
        this.prisma.apiKey.findMany({
          where,
          orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
          skip,
          take,
          select: keySelect,
        }),
      ]);

    if (!redisAvailable) {
      return {
        organizationId: orgId,
        projectId,
        advancedSchemaReady,
        redisAvailable: false,
        page: currentPage,
        pageSize: take,
        totalKeys,
        summary: {
          activeKeys: activeKeysTotal,
          keysWithBoundPolicy,
          keysApproaching: 0,
          keysCritical: 0,
          keysExceeded: 0,
          summaryScope: 'unavailable' as const,
          sharedQuotaPeriodSeconds: null as number | null,
          totalConfiguredQuota: null as number | null,
          quotaAggregationNote:
            'Redis unavailable; live usage counters were not read.',
        },
        items: [] as Array<ReturnType<UsageService['toOverviewItem']>>,
      };
    }

    const activeKeys = keys.filter((k) => k.status === ApiKeyStatus.ACTIVE);
    const peeks = await this.mapWithConcurrency(
      activeKeys,
      PEEK_CONCURRENCY,
      async (apiKey) => {
        try {
          const usage = await this.rateLimitService.peek(apiKey);
          return { apiKey, usage, error: null as string | null };
        } catch (error: unknown) {
          if (error instanceof ServiceUnavailableException) {
            throw error;
          }
          return {
            apiKey,
            usage: null,
            error: error instanceof Error ? error.message : 'peek_failed',
          };
        }
      },
    );

    const items = peeks
      .filter((row) => row.usage)
      .map((row) =>
        this.toOverviewItem(row.apiKey, row.usage!, advancedSchemaReady),
      );

    const revokedItems = keys
      .filter((k) => k.status !== ApiKeyStatus.ACTIVE)
      .map((apiKey) => ({
        apiKeyId: apiKey.id,
        name: apiKey.name,
        keyPrefix: apiKey.keyPrefix,
        status: apiKey.status,
        lastUsedAt: apiKey.lastUsedAt,
        policyId: apiKey.policyId,
        policySource: null as string | null,
        windows: [] as WindowUsage[],
        tightestUtilizationPercent: null as number | null,
        state: 'normal',
        quotaLimit: null as number | null,
        quotaPeriodSeconds: null as number | null,
        quotaUsed: null as number | null,
        quotaRemaining: null as number | null,
      }));

    const allItems = [...items, ...revokedItems];

    const quotaPeriods = new Set(
      items
        .map((item) => item.quotaPeriodSeconds)
        .filter((value): value is number => typeof value === 'number'),
    );
    const sharedQuotaPeriodSeconds =
      quotaPeriods.size === 1 ? [...quotaPeriods][0] : null;
    const totalConfiguredQuota =
      sharedQuotaPeriodSeconds == null
        ? null
        : items.reduce(
            (sum, item) =>
              sum +
              (item.quotaPeriodSeconds === sharedQuotaPeriodSeconds &&
              typeof item.quotaLimit === 'number'
                ? item.quotaLimit
                : 0),
            0,
          );

    return {
      organizationId: orgId,
      projectId,
      advancedSchemaReady,
      redisAvailable: true,
      page: currentPage,
      pageSize: take,
      totalKeys,
      summary: {
        activeKeys: activeKeysTotal,
        keysWithBoundPolicy,
        keysApproaching: items.filter((item) => item.state === 'approaching')
          .length,
        keysCritical: items.filter((item) => item.state === 'critical').length,
        keysExceeded: items.filter((item) => item.state === 'exceeded').length,
        summaryScope: 'page' as const,
        sharedQuotaPeriodSeconds,
        totalConfiguredQuota,
        quotaAggregationNote:
          sharedQuotaPeriodSeconds == null
            ? 'Configured quotas were not summed because quota periods differ or no quota windows are configured on this page.'
            : 'totalConfiguredQuota sums quotaLimit only for keys on this page that share the same quota period.',
      },
      items: allItems,
    };
  }

  parsePage(raw: number): number {
    if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < 1) {
      throw new BadRequestException('page must be an integer >= 1');
    }
    return raw;
  }

  parsePageSize(raw: number): number {
    if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < 1) {
      throw new BadRequestException('pageSize must be an integer >= 1');
    }
    return Math.min(raw, MAX_PAGE_SIZE);
  }

  private toKeyUsageResponse(
    apiKey: ApiKey,
    usage: Awaited<ReturnType<RateLimitService['peek']>>,
    advancedSchemaReady: boolean,
    redisAvailable: boolean,
  ) {
    return {
      apiKeyId: apiKey.id,
      status: apiKey.status,
      keyPrefix: apiKey.keyPrefix,
      lastUsedAt: apiKey.lastUsedAt,
      advancedSchemaReady,
      redisAvailable,
      policy: {
        id: usage.policyId,
        source: usage.source,
        shortWindowSeconds: usage.shortWindowSeconds,
        longWindowSeconds: usage.longWindowSeconds,
        burstLimit: usage.windows.find((w) => w.id === 'burst')?.limit ?? null,
        burstWindowSeconds:
          usage.windows.find((w) => w.id === 'burst')?.windowSeconds ?? null,
        quotaLimit: usage.windows.find((w) => w.id === 'quota')?.limit ?? null,
        quotaPeriodSeconds:
          usage.windows.find((w) => w.id === 'quota')?.windowSeconds ?? null,
      },
      limits: {
        requestsPerMinute: usage.minuteLimit,
        requestsPerDay: usage.dayLimit,
        shortLimit: usage.minuteLimit,
        longLimit: usage.dayLimit,
      },
      current: {
        minuteUsed: usage.minuteUsed,
        minuteRemaining: usage.minuteRemaining,
        dayUsed: usage.dayUsed,
        dayRemaining: usage.dayRemaining,
      },
      windows: usage.windows,
    };
  }

  private toOverviewItem(
    apiKey: Pick<
      ApiKey,
      'id' | 'name' | 'keyPrefix' | 'status' | 'lastUsedAt' | 'policyId'
    >,
    usage: Awaited<ReturnType<RateLimitService['peek']>>,
    _advancedSchemaReady: boolean,
  ) {
    const quota = usage.windows.find((window) => window.id === 'quota');
    const state = this.deriveState(usage.windows);
    const tightest = [...usage.windows].sort((a, b) => {
      const ra = a.limit === 0 ? 1 : a.used / a.limit;
      const rb = b.limit === 0 ? 1 : b.used / b.limit;
      return rb - ra;
    })[0];
    const tightestUtilizationPercent =
      tightest && tightest.limit > 0
        ? Math.round((tightest.used / tightest.limit) * 1000) / 10
        : null;

    return {
      apiKeyId: apiKey.id,
      name: apiKey.name,
      keyPrefix: apiKey.keyPrefix,
      status: apiKey.status,
      lastUsedAt: apiKey.lastUsedAt,
      policyId: usage.policyId,
      policySource: usage.source,
      windows: usage.windows,
      tightestUtilizationPercent,
      state,
      quotaLimit: quota?.limit ?? null,
      quotaPeriodSeconds: quota?.windowSeconds ?? null,
      quotaUsed: quota?.used ?? null,
      quotaRemaining: quota?.remaining ?? null,
    };
  }

  private deriveState(windows: WindowUsage[]): UsageWindowState {
    if (windows.some((window) => window.limit > 0 && window.remaining <= 0)) {
      return 'exceeded';
    }
    let worstRatio = 0;
    for (const window of windows) {
      if (window.limit <= 0) continue;
      worstRatio = Math.max(worstRatio, window.used / window.limit);
    }
    if (worstRatio >= CRITICAL_RATIO) return 'critical';
    if (worstRatio >= APPROACHING_RATIO) return 'approaching';
    return 'normal';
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

  private async mapWithConcurrency<T, R>(
    items: T[],
    concurrency: number,
    mapper: (item: T) => Promise<R>,
  ): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let nextIndex = 0;

    async function worker() {
      while (nextIndex < items.length) {
        const current = nextIndex;
        nextIndex += 1;
        results[current] = await mapper(items[current]);
      }
    }

    const workers = Array.from(
      { length: Math.min(concurrency, Math.max(items.length, 1)) },
      () => worker(),
    );
    await Promise.all(workers);
    return results;
  }
}
