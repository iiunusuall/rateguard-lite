import { RateLimitRuleScope } from '@prisma/client';
import { matchEndpointPathPrefix } from '../rate-limit/path-prefix-match.util';
import type { ExtraWindowConfig } from '../rate-limit/rate-limit.types';

export type SimulatePolicyInput = {
  name: string;
  description?: string | null;
  status?: 'ACTIVE' | 'INACTIVE';
  shortLimit: number;
  shortWindowSeconds: number;
  longLimit: number;
  longWindowSeconds: number;
  extraWindows?: ExtraWindowConfig[] | null;
  burstLimit?: number | null;
  burstWindowSeconds?: number | null;
  quotaLimit?: number | null;
  quotaPeriodSeconds?: number | null;
};

export type SimulateRuleInput = {
  id?: string;
  name: string;
  priority?: number;
  scope: RateLimitRuleScope | 'API_KEY' | 'CLIENT_IP' | 'USER' | 'ENDPOINT';
  matchMethod?: string | null;
  matchPathPrefix?: string | null;
  limit: number;
  windowSeconds: number;
  status?: 'ACTIVE' | 'INACTIVE';
};

export type SimulateSampleInput = {
  method?: string | null;
  path?: string | null;
  clientIp?: string | null;
  /** Synthetic subject for API_KEY-scoped rules (not a real secret). */
  apiKeyId?: string | null;
  /** Synthetic subject for USER-scoped rules. */
  userId?: string | null;
};

export type SimulatedWindow = {
  id: string;
  limit: number;
  windowSeconds: number;
  subjectKey: string;
  source: 'short' | 'long' | 'extra' | 'burst' | 'quota' | 'rule';
  ruleName?: string;
  ruleScope?: string;
};

export type PolicySimulationResult = {
  simulation: true;
  redisTouched: false;
  persisted: false;
  policyEnabled: boolean;
  summary: {
    name: string;
    description: string | null;
    who: string[];
    short: { limit: number; windowSeconds: number };
    long: { limit: number; windowSeconds: number };
    extras: Array<{ name?: string; limit: number; windowSeconds: number }>;
    burst: { limit: number; windowSeconds: number } | null;
    quota: { limit: number; windowSeconds: number } | null;
    matchedRuleCount: number;
    skippedRuleCount: number;
  };
  windows: SimulatedWindow[];
  matchedRules: Array<{
    id: string;
    name: string;
    scope: string;
    limit: number;
    windowSeconds: number;
  }>;
  skippedRules: Array<{
    id: string;
    name: string;
    scope: string;
    reason: string;
  }>;
};

function parseExtras(value: unknown): ExtraWindowConfig[] {
  if (!Array.isArray(value)) return [];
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

function ruleMatches(
  rule: SimulateRuleInput,
  sample: SimulateSampleInput,
): { ok: boolean; reason?: string } {
  if (rule.status === 'INACTIVE') {
    return { ok: false, reason: 'inactive' };
  }
  if (rule.matchMethod) {
    const method = (sample.method || '').toUpperCase();
    if (!method || method !== rule.matchMethod.toUpperCase()) {
      return { ok: false, reason: 'method_mismatch' };
    }
  }
  if (rule.matchPathPrefix) {
    const path = sample.path || '';
    if (!matchEndpointPathPrefix(path, rule.matchPathPrefix)) {
      return { ok: false, reason: 'path_mismatch' };
    }
  }
  return { ok: true };
}

function ruleSubjectKey(
  rule: SimulateRuleInput,
  sample: SimulateSampleInput,
): { key: string | null; reason?: string } {
  const scope = String(rule.scope);
  switch (scope) {
    case RateLimitRuleScope.API_KEY:
    case 'API_KEY': {
      const id = sample.apiKeyId?.trim() || 'sim-key';
      return { key: `key:${id}` };
    }
    case RateLimitRuleScope.USER:
    case 'USER': {
      const id = sample.userId?.trim() || 'sim-user';
      return { key: `user:${id}` };
    }
    case RateLimitRuleScope.CLIENT_IP:
    case 'CLIENT_IP': {
      const ip = sample.clientIp?.trim();
      if (!ip || ip === 'unknown') {
        // Gateway denies matching CLIENT_IP rules when IP is absent.
        return { key: null, reason: 'missing_client_ip_would_deny' };
      }
      return { key: `ip:${ip}` };
    }
    case RateLimitRuleScope.ENDPOINT:
    case 'ENDPOINT': {
      const method = (sample.method || 'ANY').toUpperCase();
      const prefix = rule.matchPathPrefix || sample.path || '/';
      return { key: `ep:${method}:${prefix}` };
    }
    default:
      return { key: null, reason: 'unknown_scope' };
  }
}

/**
 * Pure Phase 7 window resolution for Policy Studio simulation.
 * Does not touch Redis, databases, or persist anything.
 */
export function simulatePolicyEvaluation(
  policy: SimulatePolicyInput,
  rules: SimulateRuleInput[],
  sample: SimulateSampleInput,
): PolicySimulationResult {
  const apiKeyId = sample.apiKeyId?.trim() || 'sim-key';
  const windows: SimulatedWindow[] = [
    {
      id: 'short',
      limit: policy.shortLimit,
      windowSeconds: policy.shortWindowSeconds,
      subjectKey: `key:${apiKeyId}`,
      source: 'short',
    },
    {
      id: 'long',
      limit: policy.longLimit,
      windowSeconds: policy.longWindowSeconds,
      subjectKey: `key:${apiKeyId}`,
      source: 'long',
    },
  ];

  const extras = parseExtras(policy.extraWindows);
  for (const [index, extra] of extras.entries()) {
    windows.push({
      id: `extra:${extra.name?.trim() || index}`,
      limit: extra.limit,
      windowSeconds: extra.windowSeconds,
      subjectKey: `key:${apiKeyId}`,
      source: 'extra',
    });
  }

  let burst: PolicySimulationResult['summary']['burst'] = null;
  if (
    typeof policy.burstLimit === 'number' &&
    policy.burstLimit > 0 &&
    typeof policy.burstWindowSeconds === 'number' &&
    policy.burstWindowSeconds > 0
  ) {
    burst = {
      limit: policy.burstLimit,
      windowSeconds: policy.burstWindowSeconds,
    };
    windows.push({
      id: 'burst',
      limit: policy.burstLimit,
      windowSeconds: policy.burstWindowSeconds,
      subjectKey: `key:${apiKeyId}`,
      source: 'burst',
    });
  }

  let quota: PolicySimulationResult['summary']['quota'] = null;
  if (
    typeof policy.quotaLimit === 'number' &&
    policy.quotaLimit > 0 &&
    typeof policy.quotaPeriodSeconds === 'number' &&
    policy.quotaPeriodSeconds > 0
  ) {
    quota = {
      limit: policy.quotaLimit,
      windowSeconds: policy.quotaPeriodSeconds,
    };
    windows.push({
      id: 'quota',
      limit: policy.quotaLimit,
      windowSeconds: policy.quotaPeriodSeconds,
      subjectKey: `key:${apiKeyId}`,
      source: 'quota',
    });
  }

  const sortedRules = [...rules].sort(
    (a, b) => (a.priority ?? 100) - (b.priority ?? 100),
  );
  const matchedRules: PolicySimulationResult['matchedRules'] = [];
  const skippedRules: PolicySimulationResult['skippedRules'] = [];

  for (const [index, rule] of sortedRules.entries()) {
    const id = rule.id?.trim() || `draft-rule-${index}`;
    const match = ruleMatches(rule, sample);
    if (!match.ok) {
      skippedRules.push({
        id,
        name: rule.name,
        scope: String(rule.scope),
        reason: match.reason || 'no_match',
      });
      continue;
    }
    const subject = ruleSubjectKey(rule, sample);
    if (!subject.key) {
      skippedRules.push({
        id,
        name: rule.name,
        scope: String(rule.scope),
        reason: subject.reason || 'no_subject',
      });
      continue;
    }
    matchedRules.push({
      id,
      name: rule.name,
      scope: String(rule.scope),
      limit: rule.limit,
      windowSeconds: rule.windowSeconds,
    });
    windows.push({
      id: `rule:${id}`,
      limit: rule.limit,
      windowSeconds: rule.windowSeconds,
      subjectKey: subject.key,
      source: 'rule',
      ruleName: rule.name,
      ruleScope: String(rule.scope),
    });
  }

  const who = new Set<string>(['API_KEY']);
  for (const rule of matchedRules) {
    who.add(rule.scope);
  }

  const policyEnabled = (policy.status ?? 'ACTIVE') === 'ACTIVE';

  return {
    simulation: true,
    redisTouched: false,
    persisted: false,
    policyEnabled,
    summary: {
      name: policy.name,
      description: policy.description ?? null,
      who: [...who],
      short: {
        limit: policy.shortLimit,
        windowSeconds: policy.shortWindowSeconds,
      },
      long: {
        limit: policy.longLimit,
        windowSeconds: policy.longWindowSeconds,
      },
      extras: extras.map((e) => ({
        name: e.name,
        limit: e.limit,
        windowSeconds: e.windowSeconds,
      })),
      burst,
      quota,
      matchedRuleCount: matchedRules.length,
      skippedRuleCount: skippedRules.length,
    },
    windows,
    matchedRules,
    skippedRules,
  };
}
