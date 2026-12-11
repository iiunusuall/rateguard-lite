import { describe, expect, it } from 'vitest';
import { resolveGatewayApiBase } from '@/lib/api-base';
import {
  buildGatewayQuickstartExamples,
  buildGettingStartedSteps,
  isRequiredSetupComplete,
} from './getting-started';

const ready = {
  signedIn: true,
  organizationCount: 1,
  projectCount: 1,
  upstreamCount: 1,
  bearerConfigured: false,
  apiKeyCount: 1,
  hasTraffic: false,
  role: 'OWNER' as const,
};

describe('getting started state', () => {
  it('marks steps from backend counts and keeps bearer optional', () => {
    const steps = buildGettingStartedSteps(ready);
    expect(steps.find((step) => step.id === 'upstream')?.complete).toBe(true);
    expect(steps.find((step) => step.id === 'bearer')?.required).toBe(false);
    expect(steps.find((step) => step.id === 'bearer')?.showAction).toBe(true);
    expect(steps.find((step) => step.id === 'request')?.complete).toBe(false);
    expect(isRequiredSetupComplete(steps)).toBe(false);
  });

  it('completes required steps after recorded gateway traffic', () => {
    const steps = buildGettingStartedSteps({ ...ready, hasTraffic: true });
    expect(isRequiredSetupComplete(steps)).toBe(true);
    expect(steps.find((step) => step.id === 'analytics')?.showAction).toBe(
      true,
    );
  });

  it('does not offer bearer or analytics actions to members', () => {
    const steps = buildGettingStartedSteps({
      ...ready,
      role: 'MEMBER',
      hasTraffic: true,
    });
    expect(steps.find((step) => step.id === 'bearer')?.showAction).toBe(false);
    expect(steps.find((step) => step.id === 'analytics')?.required).toBe(false);
    expect(steps.find((step) => step.id === 'analytics')?.showAction).toBe(
      false,
    );
    expect(steps.find((step) => step.id === 'apiKey')?.showAction).toBe(false);
  });

  it('points an empty account at organization setup only', () => {
    const steps = buildGettingStartedSteps({
      signedIn: true,
      organizationCount: 0,
      projectCount: 0,
      upstreamCount: 0,
      bearerConfigured: false,
      apiKeyCount: 0,
      hasTraffic: false,
      role: undefined,
    });
    expect(steps.find((step) => step.id === 'organization')?.showAction).toBe(
      true,
    );
    expect(steps.find((step) => step.id === 'project')?.showAction).toBe(false);
    expect(steps.find((step) => step.id === 'upstream')?.showAction).toBe(
      false,
    );
  });
});

describe('gateway quickstart examples', () => {
  it('uses the proxied path, the API key header, and distinct 429 and 503 bodies', () => {
    const examples = buildGatewayQuickstartExamples({
      apiBase: 'http://localhost:3000/',
      slug: 'billing',
    });
    expect(examples.curl).toBe(
      'curl -sS -H "X-API-Key: YOUR_API_KEY" "http://localhost:3000/v1/gateway/billing/users/123"',
    );
    expect(examples.curl).not.toContain('/v1/gateway/billing/v1/gateway');
    expect(examples.rateLimited).toContain('"statusCode": 429');
    expect(examples.rateLimited).toContain('Rate limit exceeded');
    expect(examples.infrastructure).toContain('"statusCode": 503');
    expect(examples.infrastructure).toContain(
      'Rate limiting temporarily unavailable',
    );
    expect(examples.curl).not.toMatch(/whsec_|Bearer [A-Za-z0-9]/);
  });

  it('keeps gateway curl origin independent from the relative browser API base', () => {
    const gatewayBase = resolveGatewayApiBase({
      nodeEnv: 'production',
      nextPublicGatewayApiUrl: 'https://demo-api.onrender.com',
    });
    expect(gatewayBase).toBe('https://demo-api.onrender.com');
    const examples = buildGatewayQuickstartExamples({
      apiBase: gatewayBase,
      slug: 'billing',
    });
    expect(examples.curl).toContain('https://demo-api.onrender.com/v1/gateway/');
    expect(examples.curl).not.toMatch(/"(?:\/v1\/gateway)/);
  });
});
