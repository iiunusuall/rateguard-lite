import type { ApiKeyUsageDto, RateLimitWindowUsage } from '@rateguard/shared';
import {
  maskApiKeyPrefix,
  policySourceLabelKey,
  usageProgressPercent,
  visibleWindowsForSchema,
} from './map-overview';

export type KeyUsageLiveAvailability =
  | 'available'
  | 'unavailable'
  | 'unknown';

export type KeyUsageSummaryMetric = {
  id: 'shortUsed' | 'shortRemaining' | 'longUsed' | 'longRemaining' | 'quotaUsed' | 'quotaRemaining';
  used: number | null;
  remaining: number | null;
  limit: number | null;
  percent: number | null;
  available: boolean;
};

export type MappedKeyUsage = {
  apiKeyId: string;
  keyPrefixMasked: string;
  status: string;
  revoked: boolean;
  lastUsedAt: string | Date | null;
  advancedSchemaReady: boolean;
  redisAvailable: boolean;
  liveAvailability: KeyUsageLiveAvailability;
  policyId: string | null;
  policySourceKey: string;
  hasPolicyId: boolean;
  shortWindowSeconds: number | null;
  longWindowSeconds: number | null;
  burstLimit: number | null;
  burstWindowSeconds: number | null;
  quotaLimit: number | null;
  quotaPeriodSeconds: number | null;
  hasQuotaConfig: boolean;
  hasBurstConfig: boolean;
  shortLimit: number | null;
  longLimit: number | null;
  windows: RateLimitWindowUsage[];
  summaryMetrics: KeyUsageSummaryMetric[];
};

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Map the enriched single-key usage DTO into an honest UI view model. */
export function mapApiKeyUsage(
  dto: ApiKeyUsageDto | null | undefined,
): MappedKeyUsage | null {
  if (!dto || typeof dto !== 'object') return null;

  const redisAvailable = dto.redisAvailable !== false;
  const advancedSchemaReady = Boolean(dto.advancedSchemaReady);
  const windows = visibleWindowsForSchema(dto.windows, advancedSchemaReady);
  const status = typeof dto.status === 'string' ? dto.status : 'UNKNOWN';
  const revoked = status === 'REVOKED';

  const quotaLimit = finiteOrNull(dto.policy?.quotaLimit);
  const quotaPeriodSeconds = finiteOrNull(dto.policy?.quotaPeriodSeconds);
  const burstLimit = finiteOrNull(dto.policy?.burstLimit);
  const burstWindowSeconds = finiteOrNull(dto.policy?.burstWindowSeconds);

  const shortLimit = finiteOrNull(
    dto.limits?.shortLimit ?? dto.limits?.requestsPerMinute,
  );
  const longLimit = finiteOrNull(
    dto.limits?.longLimit ?? dto.limits?.requestsPerDay,
  );

  const minuteUsed = redisAvailable ? finiteOrNull(dto.current?.minuteUsed) : null;
  const minuteRemaining = redisAvailable
    ? finiteOrNull(dto.current?.minuteRemaining)
    : null;
  const dayUsed = redisAvailable ? finiteOrNull(dto.current?.dayUsed) : null;
  const dayRemaining = redisAvailable
    ? finiteOrNull(dto.current?.dayRemaining)
    : null;

  const quotaWindow = windows.find((window) => window.id === 'quota');
  const quotaUsed = redisAvailable
    ? finiteOrNull(quotaWindow?.used)
    : null;
  const quotaRemaining = redisAvailable
    ? finiteOrNull(quotaWindow?.remaining)
    : null;

  const liveAvailability: KeyUsageLiveAvailability = redisAvailable
    ? 'available'
    : 'unavailable';

  const summaryMetrics: KeyUsageSummaryMetric[] = [
    {
      id: 'shortUsed',
      used: minuteUsed,
      remaining: minuteRemaining,
      limit: shortLimit,
      percent: redisAvailable
        ? usageProgressPercent(minuteUsed, shortLimit)
        : null,
      available: redisAvailable && minuteUsed != null && shortLimit != null,
    },
    {
      id: 'shortRemaining',
      used: minuteUsed,
      remaining: minuteRemaining,
      limit: shortLimit,
      percent: null,
      available: redisAvailable && minuteRemaining != null,
    },
    {
      id: 'longUsed',
      used: dayUsed,
      remaining: dayRemaining,
      limit: longLimit,
      percent: redisAvailable ? usageProgressPercent(dayUsed, longLimit) : null,
      available: redisAvailable && dayUsed != null && longLimit != null,
    },
    {
      id: 'longRemaining',
      used: dayUsed,
      remaining: dayRemaining,
      limit: longLimit,
      percent: null,
      available: redisAvailable && dayRemaining != null,
    },
  ];

  if (quotaLimit != null && quotaLimit > 0) {
    summaryMetrics.push(
      {
        id: 'quotaUsed',
        used: quotaUsed,
        remaining: quotaRemaining,
        limit: quotaLimit,
        percent: redisAvailable
          ? usageProgressPercent(quotaUsed, quotaLimit)
          : null,
        available: redisAvailable && quotaUsed != null,
      },
      {
        id: 'quotaRemaining',
        used: quotaUsed,
        remaining: quotaRemaining,
        limit: quotaLimit,
        percent: null,
        available: redisAvailable && quotaRemaining != null,
      },
    );
  }

  return {
    apiKeyId: dto.apiKeyId,
    keyPrefixMasked: maskApiKeyPrefix(dto.keyPrefix),
    status,
    revoked,
    lastUsedAt: dto.lastUsedAt ?? null,
    advancedSchemaReady,
    redisAvailable,
    liveAvailability,
    policyId: dto.policy?.id ?? null,
    policySourceKey: policySourceLabelKey(dto.policy?.source),
    hasPolicyId: Boolean(dto.policy?.id),
    shortWindowSeconds: finiteOrNull(dto.policy?.shortWindowSeconds),
    longWindowSeconds: finiteOrNull(dto.policy?.longWindowSeconds),
    burstLimit,
    burstWindowSeconds,
    quotaLimit,
    quotaPeriodSeconds,
    hasQuotaConfig: quotaLimit != null && quotaLimit > 0,
    hasBurstConfig: burstLimit != null && burstLimit > 0,
    shortLimit,
    longLimit,
    windows: redisAvailable ? windows : [],
    summaryMetrics,
  };
}

export function classifyKeyUsageError(
  status: number | null | undefined,
): 'forbidden' | 'not_found' | 'redis_unavailable' | 'error' {
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 503) return 'redis_unavailable';
  return 'error';
}

export function apiKeyUsageHref(
  apiKeyId: string,
  options?: {
    from?: 'quota' | 'management';
    orgId?: string;
    projectId?: string;
    name?: string;
  },
): string {
  const params = new URLSearchParams();
  if (options?.from) params.set('from', options.from);
  if (options?.orgId) params.set('orgId', options.orgId);
  if (options?.projectId) params.set('projectId', options.projectId);
  if (options?.name) params.set('name', options.name);
  const query = params.toString();
  return query
    ? `/monitoring/quota/keys/${encodeURIComponent(apiKeyId)}?${query}`
    : `/monitoring/quota/keys/${encodeURIComponent(apiKeyId)}`;
}

export function assertNoRawKeyLeak(payload: unknown, rawCandidates: string[] = []): boolean {
  const serialized = JSON.stringify(payload);
  if (/keyHash/i.test(serialized)) return false;
  if (/rg_live_[A-Za-z0-9]{20,}/.test(serialized)) return false;
  for (const candidate of rawCandidates) {
    if (candidate && serialized.includes(candidate)) return false;
  }
  return true;
}
