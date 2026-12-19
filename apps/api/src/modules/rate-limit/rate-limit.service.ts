import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiKey,
  PolicyStatus,
  RateLimitRule,
  RateLimitRuleScope,
} from '@prisma/client';
import { RedisService } from '../../redis/redis.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ADOPT_LEGACY_COUNTER_LUA } from './adopt-legacy-counter.lua';
import { FIXED_WINDOW_LUA } from './fixed-window.lua';
import { MULTI_WINDOW_LUA } from './multi-window.lua';
import {
  DEFAULT_LONG_LIMIT,
  DEFAULT_LONG_WINDOW_SECONDS,
  DEFAULT_SHORT_LIMIT,
  DEFAULT_SHORT_WINDOW_SECONDS,
} from '../policies/policy.defaults';
import {
  isMissingPolicySchemaError,
  isPolicySchemaReady,
} from '../policies/policy-schema';
import {
  isAdvancedRateLimitSchemaReady,
  isMissingAdvancedRateLimitSchemaError,
  POLICY_ADVANCED_SELECT,
  POLICY_BASE_SELECT,
} from './advanced-schema';
import { matchEndpointPathPrefix } from './path-prefix-match.util';
import type {
  ConsumeContext,
  EffectiveRateLimits,
  ExtraWindowConfig,
  RateLimitDecision,
  RateLimitWindowSpec,
  WindowUsage,
} from './rate-limit.types';
import {
  buildLegacyMultiWindowCounterKey,
  buildRedisCounterKey,
  isShortOrLongWindow,
  resolveRedisCounterKeyMode,
} from './redis-counter-key';

export type {
  EffectiveRateLimits,
  RateLimitDecision,
  ConsumeContext,
} from './rate-limit.types';
export {
  buildRedisCounterKey,
  resolveRedisCounterKeyMode,
} from './redis-counter-key';

@Injectable()
export class RateLimitService {
  private readonly logger = new Logger(RateLimitService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async resolveEffectiveLimits(
    apiKey: ApiKey,
    context?: ConsumeContext,
  ): Promise<EffectiveRateLimits> {
    const schemaReady = await isPolicySchemaReady(this.prisma);
    if (!schemaReady) {
      return this.legacyLimits(apiKey);
    }

    const advancedReady = await isAdvancedRateLimitSchemaReady(this.prisma);
    const select = advancedReady ? POLICY_ADVANCED_SELECT : POLICY_BASE_SELECT;

    try {
      if (apiKey.policyId) {
        const bound = await this.prisma.rateLimitPolicy.findFirst({
          where: {
            id: apiKey.policyId,
            projectId: apiKey.projectId,
            status: PolicyStatus.ACTIVE,
          },
          select,
        });
        if (bound) {
          return this.buildEffectiveFromPolicy(
            bound,
            'api_key_policy',
            apiKey,
            context,
            advancedReady,
          );
        }
      }

      const projectDefault = await this.prisma.rateLimitPolicy.findFirst({
        where: {
          projectId: apiKey.projectId,
          isDefault: true,
          status: PolicyStatus.ACTIVE,
        },
        select,
      });
      if (projectDefault) {
        return this.buildEffectiveFromPolicy(
          projectDefault,
          'project_default',
          apiKey,
          context,
          advancedReady,
        );
      }
    } catch (error: unknown) {
      if (
        isMissingPolicySchemaError(error) ||
        isMissingAdvancedRateLimitSchemaError(error)
      ) {
        // Fall through to legacy.
      } else {
        this.logger.error(
          `Unexpected policy resolution error: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        throw error;
      }
    }

    return this.legacyLimits(apiKey);
  }

  private async buildEffectiveFromPolicy(
    policy: {
      id: string;
      shortLimit: number;
      shortWindowSeconds: number;
      longLimit: number;
      longWindowSeconds: number;
      extraWindows?: unknown;
      burstLimit?: number | null;
      burstWindowSeconds?: number | null;
      quotaLimit?: number | null;
      quotaPeriodSeconds?: number | null;
    },
    source: EffectiveRateLimits['source'],
    apiKey: ApiKey,
    context: ConsumeContext | undefined,
    advancedReady: boolean,
  ): Promise<EffectiveRateLimits> {
    const windows: RateLimitWindowSpec[] = [
      {
        id: 'short',
        limit: policy.shortLimit,
        windowSeconds: policy.shortWindowSeconds,
        subjectKey: `key:${apiKey.id}`,
      },
      {
        id: 'long',
        limit: policy.longLimit,
        windowSeconds: policy.longWindowSeconds,
        subjectKey: `key:${apiKey.id}`,
      },
    ];

    let burstLimit: number | null = null;
    let burstWindowSeconds: number | null = null;
    let quotaLimit: number | null = null;
    let quotaPeriodSeconds: number | null = null;

    if (advancedReady) {
      const extras = parseExtraWindows(policy.extraWindows);
      for (const [index, extra] of extras.entries()) {
        windows.push({
          id: `extra:${extra.name?.trim() || index}`,
          limit: extra.limit,
          windowSeconds: extra.windowSeconds,
          subjectKey: `key:${apiKey.id}`,
        });
      }

      if (
        typeof policy.burstLimit === 'number' &&
        policy.burstLimit > 0 &&
        typeof policy.burstWindowSeconds === 'number' &&
        policy.burstWindowSeconds > 0
      ) {
        burstLimit = policy.burstLimit;
        burstWindowSeconds = policy.burstWindowSeconds;
        windows.push({
          id: 'burst',
          limit: policy.burstLimit,
          windowSeconds: policy.burstWindowSeconds,
          subjectKey: `key:${apiKey.id}`,
        });
      }

      if (
        typeof policy.quotaLimit === 'number' &&
        policy.quotaLimit > 0 &&
        typeof policy.quotaPeriodSeconds === 'number' &&
        policy.quotaPeriodSeconds > 0
      ) {
        quotaLimit = policy.quotaLimit;
        quotaPeriodSeconds = policy.quotaPeriodSeconds;
        windows.push({
          id: 'quota',
          limit: policy.quotaLimit,
          windowSeconds: policy.quotaPeriodSeconds,
          subjectKey: `key:${apiKey.id}`,
        });
      }

      const ruleWindows = await this.resolveMatchingRuleWindows(
        apiKey,
        policy.id,
        context,
      );
      windows.push(...ruleWindows);
    }

    return {
      shortLimit: policy.shortLimit,
      shortWindowSeconds: policy.shortWindowSeconds,
      longLimit: policy.longLimit,
      longWindowSeconds: policy.longWindowSeconds,
      policyId: policy.id,
      source,
      minuteLimit: policy.shortLimit,
      dayLimit: policy.longLimit,
      windows: dedupeWindows(windows),
      burstLimit,
      burstWindowSeconds,
      quotaLimit,
      quotaPeriodSeconds,
    };
  }

  private async resolveMatchingRuleWindows(
    apiKey: ApiKey,
    policyId: string,
    context: ConsumeContext | undefined,
  ): Promise<RateLimitWindowSpec[]> {
    let rules: RateLimitRule[] = [];
    try {
      rules = await this.prisma.rateLimitRule.findMany({
        where: {
          projectId: apiKey.projectId,
          status: PolicyStatus.ACTIVE,
          OR: [{ policyId: null }, { policyId }],
        },
        orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
      });
    } catch (error: unknown) {
      if (isMissingAdvancedRateLimitSchemaError(error)) {
        return [];
      }
      throw error;
    }

    const out: RateLimitWindowSpec[] = [];
    for (const rule of rules) {
      if (!this.ruleMatches(rule, apiKey, context)) {
        continue;
      }
      const subjectKey = this.ruleSubjectKey(rule, apiKey, context);
      if (!subjectKey) {
        if (rule.scope === RateLimitRuleScope.CLIENT_IP) {
          // Matching IP rules must not be silently dropped (ADV / RG-2026-06).
          throw new ForbiddenException(
            'Client IP is required to evaluate IP-scoped rate-limit rules',
          );
        }
        continue;
      }
      out.push({
        id: `rule:${rule.id}`,
        limit: rule.limit,
        windowSeconds: rule.windowSeconds,
        subjectKey,
      });
    }
    return out;
  }

  private ruleMatches(
    rule: RateLimitRule,
    _apiKey: ApiKey,
    context: ConsumeContext | undefined,
  ): boolean {
    if (rule.matchMethod) {
      const method = (context?.method || '').toUpperCase();
      if (method !== rule.matchMethod.toUpperCase()) {
        return false;
      }
    }
    if (rule.matchPathPrefix) {
      const path = context?.path || '';
      if (!matchEndpointPathPrefix(path, rule.matchPathPrefix)) {
        return false;
      }
    }
    if (rule.scope === RateLimitRuleScope.ENDPOINT && !rule.matchPathPrefix) {
      // Endpoint scope without a path prefix would be project-wide; still valid.
      return true;
    }
    return true;
  }

  private ruleSubjectKey(
    rule: RateLimitRule,
    apiKey: ApiKey,
    context: ConsumeContext | undefined,
  ): string | null {
    switch (rule.scope) {
      case RateLimitRuleScope.API_KEY:
        return `key:${apiKey.id}`;
      case RateLimitRuleScope.USER:
        return `user:${apiKey.userId}`;
      case RateLimitRuleScope.CLIENT_IP: {
        const ip = context?.clientIp?.trim();
        if (!ip || ip === 'unknown') {
          // Signal missing subject; caller denies rather than skipping the rule.
          return null;
        }
        return `ip:${ip}`;
      }
      case RateLimitRuleScope.ENDPOINT: {
        const method = (context?.method || 'ANY').toUpperCase();
        const prefix = rule.matchPathPrefix || context?.path || '/';
        return `ep:${method}:${prefix}`;
      }
      default:
        return null;
    }
  }

  private legacyLimits(apiKey: ApiKey): EffectiveRateLimits {
    const shortLimit = apiKey.requestsPerMinute || DEFAULT_SHORT_LIMIT;
    const longLimit = apiKey.requestsPerDay || DEFAULT_LONG_LIMIT;
    return {
      shortLimit,
      shortWindowSeconds: DEFAULT_SHORT_WINDOW_SECONDS,
      longLimit,
      longWindowSeconds: DEFAULT_LONG_WINDOW_SECONDS,
      policyId: null,
      source: 'legacy',
      minuteLimit: shortLimit,
      dayLimit: longLimit,
      windows: [
        {
          id: 'short',
          limit: shortLimit,
          windowSeconds: DEFAULT_SHORT_WINDOW_SECONDS,
          subjectKey: `key:${apiKey.id}`,
        },
        {
          id: 'long',
          limit: longLimit,
          windowSeconds: DEFAULT_LONG_WINDOW_SECONDS,
          subjectKey: `key:${apiKey.id}`,
        },
      ],
      burstLimit: null,
      burstWindowSeconds: null,
      quotaLimit: null,
      quotaPeriodSeconds: null,
    };
  }

  async consume(
    apiKey: ApiKey,
    context?: ConsumeContext,
  ): Promise<RateLimitDecision> {
    const limits = await this.resolveEffectiveLimits(apiKey, context);
    try {
      return await this.consumeWindows(limits);
    } catch (error: unknown) {
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }
      return this.handleRedisFailure(limits, error);
    }
  }

  private async consumeWindows(
    limits: EffectiveRateLimits,
  ): Promise<RateLimitDecision> {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const windows = limits.windows;
    const mode = resolveRedisCounterKeyMode(windows);
    await this.adoptLegacyShortLongCounters(windows, nowSeconds);

    if (mode === 'dual-legacy') {
      return this.consumeDualLegacy(limits, nowSeconds);
    }

    const keys: string[] = [];
    const argLimits: number[] = [];
    const argTtls: number[] = [];
    for (const window of windows) {
      keys.push(buildRedisCounterKey(window, nowSeconds, 'multi'));
      argLimits.push(window.limit);
      argTtls.push(
        window.windowSeconds +
          Math.min(3600, Math.max(60, window.windowSeconds)),
      );
    }

    const raw = (await this.redis.eval(MULTI_WINDOW_LUA, keys, [
      windows.length,
      ...argLimits,
      ...argTtls,
    ])) as Array<string | number>;

    const allowed = Number(raw[0]) === 1;
    const deniedIndex = Number(raw[1]);
    const retryAfter = Number(raw[2] || 0);
    const usedCounts = raw.slice(3).map((v) => Number(v));

    return this.toDecision(
      limits,
      windows,
      usedCounts,
      allowed,
      deniedIndex,
      retryAfter,
      nowSeconds,
    );
  }

  /** Preserve original dual-window Lua path for the common case (tests + perf). */
  private async consumeDualLegacy(
    limits: EffectiveRateLimits,
    nowSeconds: number,
  ): Promise<RateLimitDecision> {
    const shortKeyLegacy = buildRedisCounterKey(
      limits.windows[0],
      nowSeconds,
      'dual-legacy',
    );
    const longKeyLegacy = buildRedisCounterKey(
      limits.windows[1],
      nowSeconds,
      'dual-legacy',
    );

    const shortTtl = limits.shortWindowSeconds + 60;
    const longTtl = limits.longWindowSeconds + 3600;

    const raw = (await this.redis.eval(
      FIXED_WINDOW_LUA,
      [shortKeyLegacy, longKeyLegacy],
      [limits.shortLimit, limits.longLimit, shortTtl, longTtl],
    )) as Array<string | number>;

    const allowed = Number(raw[0]) === 1;
    const minuteUsed = Number(raw[1]);
    const dayUsed = Number(raw[2]);
    const reason = String(raw[3] || '');
    const retryAfter = Number(raw[4] || 0);
    const deniedIndex = allowed ? -1 : reason === 'day' ? 1 : 0;

    return this.toDecision(
      limits,
      limits.windows,
      [minuteUsed, dayUsed],
      allowed,
      deniedIndex,
      retryAfter,
      nowSeconds,
    );
  }

  private toDecision(
    limits: EffectiveRateLimits,
    windows: RateLimitWindowSpec[],
    usedCounts: number[],
    allowed: boolean,
    deniedIndex: number,
    retryAfter: number,
    nowSeconds: number,
  ): RateLimitDecision {
    const usages: WindowUsage[] = windows.map((window, index) => {
      const used = usedCounts[index] ?? 0;
      const bucket = Math.floor(nowSeconds / window.windowSeconds);
      const bucketEnd = (bucket + 1) * window.windowSeconds;
      const resetSeconds = Math.max(1, bucketEnd - nowSeconds);
      return {
        id: window.id,
        limit: window.limit,
        used: Math.min(used, window.limit),
        remaining: Math.max(window.limit - used, 0),
        windowSeconds: window.windowSeconds,
        resetSeconds,
      };
    });

    const short = usages.find((u) => u.id === 'short') ?? usages[0];
    const long = usages.find((u) => u.id === 'long') ?? usages[1] ?? usages[0];

    // Primary = tightest remaining (lowest remaining/limit ratio, then lowest remaining).
    const primary = [...usages].sort((a, b) => {
      const ra = a.limit === 0 ? 0 : a.remaining / a.limit;
      const rb = b.limit === 0 ? 0 : b.remaining / b.limit;
      if (ra !== rb) return ra - rb;
      return a.remaining - b.remaining;
    })[0];

    let deniedBy: RateLimitDecision['deniedBy'];
    let deniedWindowId: string | undefined;
    if (!allowed && deniedIndex >= 0 && deniedIndex < windows.length) {
      deniedWindowId = windows[deniedIndex].id;
      if (deniedWindowId === 'short') deniedBy = 'minute';
      else if (deniedWindowId === 'long') deniedBy = 'day';
      else if (deniedWindowId === 'burst') deniedBy = 'burst';
      else if (deniedWindowId === 'quota') deniedBy = 'quota';
      else if (deniedWindowId.startsWith('rule:')) deniedBy = 'rule';
      else deniedBy = 'window';
    }

    return {
      allowed,
      minuteLimit: limits.minuteLimit,
      minuteUsed: short?.used ?? 0,
      minuteRemaining: short?.remaining ?? 0,
      dayLimit: limits.dayLimit,
      dayUsed: long?.used ?? 0,
      dayRemaining: long?.remaining ?? 0,
      shortWindowSeconds: limits.shortWindowSeconds,
      longWindowSeconds: limits.longWindowSeconds,
      policyId: limits.policyId,
      source: limits.source,
      windows: usages,
      primaryLimit: primary?.limit ?? limits.minuteLimit,
      primaryRemaining: primary?.remaining ?? 0,
      primaryResetSeconds: primary?.resetSeconds ?? limits.shortWindowSeconds,
      retryAfterSeconds: allowed
        ? undefined
        : retryAfterForDenial(
            usages,
            deniedIndex,
            retryAfter,
            primary?.resetSeconds,
          ),
      deniedBy,
      deniedWindowId,
    };
  }

  private handleRedisFailure(
    limits: EffectiveRateLimits,
    error: unknown,
  ): RateLimitDecision {
    void error;
    const failOpen = this.config.get<boolean>('rateLimitFailOpen') === true;
    if (!failOpen) {
      this.logger.warn(
        'API key rate-limit backend unavailable; fail-closed (503)',
      );
      throw new ServiceUnavailableException(
        'Rate limiting temporarily unavailable. Try again later.',
      );
    }
    this.logger.warn(
      'API key rate-limit backend unavailable; fail-open (RATE_LIMIT_FAIL_OPEN=true)',
    );
    const nowSeconds = Math.floor(Date.now() / 1000);
    return this.toDecision(
      limits,
      limits.windows,
      limits.windows.map(() => 0),
      true,
      -1,
      0,
      nowSeconds,
    );
  }

  async peek(
    apiKey: ApiKey,
    context?: ConsumeContext,
  ): Promise<
    Omit<
      RateLimitDecision,
      'allowed' | 'retryAfterSeconds' | 'deniedBy' | 'deniedWindowId'
    >
  > {
    const limits = await this.resolveEffectiveLimits(apiKey, context);
    const nowSeconds = Math.floor(Date.now() / 1000);

    try {
      await this.adoptLegacyShortLongCounters(limits.windows, nowSeconds);
      const usedCounts: number[] = [];
      for (const window of limits.windows) {
        const key = buildRedisCounterKey(window, nowSeconds);
        const raw = await this.redis.get(key);
        usedCounts.push(raw ? parseInt(raw, 10) : 0);
      }

      const decision = this.toDecision(
        limits,
        limits.windows,
        usedCounts,
        true,
        -1,
        0,
        nowSeconds,
      );
      const {
        allowed: _a,
        retryAfterSeconds: _r,
        deniedBy: _d,
        deniedWindowId: _w,
        ...rest
      } = decision;
      return rest;
    } catch (error: unknown) {
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }
      // Peek must never invent zero usage when Redis is unavailable.
      this.logger.warn(
        'API key usage peek failed; Redis counter backend unavailable',
      );
      throw new ServiceUnavailableException(
        'Rate limiting temporarily unavailable. Try again later.',
      );
    }
  }

  /**
   * Preserve short/long enforcement for keys written under the historical
   * rl:w: namespace when extra windows were enabled.
   */
  private async adoptLegacyShortLongCounters(
    windows: RateLimitWindowSpec[],
    nowSeconds: number,
  ): Promise<void> {
    for (const window of windows) {
      if (!isShortOrLongWindow(window)) {
        continue;
      }
      const canonical = buildRedisCounterKey(window, nowSeconds);
      const legacy = buildLegacyMultiWindowCounterKey(window, nowSeconds);
      if (!legacy) {
        continue;
      }
      await this.redis.eval(ADOPT_LEGACY_COUNTER_LUA, [canonical, legacy], []);
    }
  }

  /**
   * @deprecated Prefer epoch-floor buckets via resolveEffectiveLimits.
   * Kept for unit tests that assert UTC formatting helpers.
   */
  formatUtc(kind: 'minute' | 'day', now: Date = new Date()): string {
    const y = now.getUTCFullYear();
    const m = String(now.getUTCMonth() + 1).padStart(2, '0');
    const d = String(now.getUTCDate()).padStart(2, '0');
    if (kind === 'day') {
      return `${y}${m}${d}`;
    }
    const h = String(now.getUTCHours()).padStart(2, '0');
    const min = String(now.getUTCMinutes()).padStart(2, '0');
    return `${y}${m}${d}${h}${min}`;
  }
}

function parseExtraWindows(value: unknown): ExtraWindowConfig[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: ExtraWindowConfig[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const limit = Number((entry as { limit?: unknown }).limit);
    const windowSeconds = Number(
      (entry as { windowSeconds?: unknown }).windowSeconds,
    );
    if (
      !Number.isFinite(limit) ||
      limit < 1 ||
      !Number.isFinite(windowSeconds) ||
      windowSeconds < 1
    ) {
      continue;
    }
    const name = (entry as { name?: unknown }).name;
    out.push({
      limit: Math.floor(limit),
      windowSeconds: Math.floor(windowSeconds),
      name: typeof name === 'string' ? name.slice(0, 64) : undefined,
    });
  }
  return out.slice(0, 8);
}

/**
 * Redis key TTL is longer than the fixed window, so it must not be sent as
 * Retry-After. Clients wait until the denied window's bucket resets.
 */
function retryAfterForDenial(
  usages: WindowUsage[],
  deniedIndex: number,
  redisTtlSeconds: number,
  primaryResetSeconds: number | undefined,
): number | undefined {
  const denied =
    deniedIndex >= 0 && deniedIndex < usages.length
      ? usages[deniedIndex]
      : undefined;
  if (denied) {
    return denied.resetSeconds;
  }
  if (redisTtlSeconds > 0) {
    return redisTtlSeconds;
  }
  return primaryResetSeconds;
}

function dedupeWindows(windows: RateLimitWindowSpec[]): RateLimitWindowSpec[] {
  const seen = new Set<string>();
  const out: RateLimitWindowSpec[] = [];
  for (const window of windows) {
    const key = `${window.id}|${window.subjectKey}|${window.windowSeconds}|${window.limit}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(window);
  }
  return out;
}
