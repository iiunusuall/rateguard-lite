import type { RateLimitWindowUsage } from '@rateguard/shared';

export type UsageWindowState =
  | 'normal'
  | 'approaching'
  | 'critical'
  | 'exceeded';

export type UsageSummaryScope = 'page' | 'unavailable';

export type ProjectUsageOverviewItem = {
  apiKeyId: string;
  name: string;
  keyPrefix: string;
  status: string;
  lastUsedAt: string | Date | null;
  policyId: string | null;
  policySource: string | null;
  windows: RateLimitWindowUsage[];
  tightestUtilizationPercent: number | null;
  state: UsageWindowState;
  quotaLimit: number | null;
  quotaPeriodSeconds: number | null;
  quotaUsed: number | null;
  quotaRemaining: number | null;
};

export type ProjectUsageOverview = {
  organizationId: string;
  projectId: string;
  advancedSchemaReady: boolean;
  redisAvailable: boolean;
  page: number;
  pageSize: number;
  totalKeys: number;
  summary: {
    activeKeys: number;
    keysWithBoundPolicy: number;
    keysApproaching: number;
    keysCritical: number;
    keysExceeded: number;
    summaryScope: UsageSummaryScope;
    sharedQuotaPeriodSeconds: number | null;
    totalConfiguredQuota: number | null;
    quotaAggregationNote: string;
  };
  items: ProjectUsageOverviewItem[];
};
