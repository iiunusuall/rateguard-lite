import { RateLimitRuleScope } from '@prisma/client';
import { simulatePolicyEvaluation } from './policy-simulate.util';

describe('simulatePolicyEvaluation', () => {
  const basePolicy = {
    name: 'Studio',
    shortLimit: 10,
    shortWindowSeconds: 60,
    longLimit: 1000,
    longWindowSeconds: 86400,
    status: 'ACTIVE' as const,
    burstLimit: 5,
    burstWindowSeconds: 1,
    quotaLimit: 50000,
    quotaPeriodSeconds: 2592000,
    extraWindows: [{ name: 'hour', limit: 500, windowSeconds: 3600 }],
  };

  it('builds multi-window simulation without redis or persistence flags', () => {
    const result = simulatePolicyEvaluation(basePolicy, [], {
      method: 'GET',
      path: '/v1/items',
      apiKeyId: 'key-1',
    });

    expect(result.simulation).toBe(true);
    expect(result.redisTouched).toBe(false);
    expect(result.persisted).toBe(false);
    expect(result.policyEnabled).toBe(true);
    expect(result.windows.map((w) => w.source)).toEqual(
      expect.arrayContaining(['short', 'long', 'extra', 'burst', 'quota']),
    );
    expect(result.summary.burst?.limit).toBe(5);
    expect(result.summary.quota?.limit).toBe(50000);
  });

  it('matches ENDPOINT rules and skips CLIENT_IP without IP', () => {
    const result = simulatePolicyEvaluation(
      basePolicy,
      [
        {
          name: 'writes',
          scope: RateLimitRuleScope.ENDPOINT,
          matchMethod: 'POST',
          matchPathPrefix: '/v1/',
          limit: 30,
          windowSeconds: 60,
        },
        {
          name: 'per-ip',
          scope: RateLimitRuleScope.CLIENT_IP,
          limit: 20,
          windowSeconds: 60,
        },
      ],
      { method: 'POST', path: '/v1/orders', apiKeyId: 'k1' },
    );

    expect(result.matchedRules).toHaveLength(1);
    expect(result.matchedRules[0].name).toBe('writes');
    expect(
      result.skippedRules.some((r) => r.reason === 'missing_client_ip_would_deny'),
    ).toBe(true);
  });

  it('uses segment-aware path prefixes (same as enforcement)', () => {
    const matched = simulatePolicyEvaluation(
      basePolicy,
      [
        {
          name: 'users',
          scope: RateLimitRuleScope.ENDPOINT,
          matchPathPrefix: '/users',
          limit: 10,
          windowSeconds: 60,
        },
      ],
      { method: 'GET', path: '/users/123', apiKeyId: 'k1' },
    );
    expect(matched.matchedRules).toHaveLength(1);

    const skipped = simulatePolicyEvaluation(
      basePolicy,
      [
        {
          name: 'users',
          scope: RateLimitRuleScope.ENDPOINT,
          matchPathPrefix: '/users',
          limit: 10,
          windowSeconds: 60,
        },
      ],
      { method: 'GET', path: '/users-admin', apiKeyId: 'k1' },
    );
    expect(skipped.matchedRules).toHaveLength(0);
    expect(skipped.skippedRules.some((r) => r.reason === 'path_mismatch')).toBe(
      true,
    );
  });

  it('marks inactive policies in summary', () => {
    const result = simulatePolicyEvaluation(
      { ...basePolicy, status: 'INACTIVE' },
      [],
      {},
    );
    expect(result.policyEnabled).toBe(false);
  });
});
