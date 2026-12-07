import type {
  PolicySimulateRequest,
  PolicySimulateResult,
  RateLimitExtraWindow,
  RateLimitPolicyDto,
  RateLimitRuleDto,
  RateLimitRuleScope,
} from '@rateguard/shared';
import { apiFetch } from '@/lib/api';

export type CreatePolicyInput = {
  name: string;
  description?: string;
  shortLimit: number;
  shortWindowSeconds: number;
  longLimit: number;
  longWindowSeconds: number;
  isDefault?: boolean;
  extraWindows?: RateLimitExtraWindow[] | null;
  burstLimit?: number | null;
  burstWindowSeconds?: number | null;
  quotaLimit?: number | null;
  quotaPeriodSeconds?: number | null;
};

export type UpdatePolicyInput = {
  name?: string;
  description?: string | null;
  shortLimit?: number;
  shortWindowSeconds?: number;
  longLimit?: number;
  longWindowSeconds?: number;
  extraWindows?: RateLimitExtraWindow[] | null;
  burstLimit?: number | null;
  burstWindowSeconds?: number | null;
  quotaLimit?: number | null;
  quotaPeriodSeconds?: number | null;
};

export type CreateRuleInput = {
  name: string;
  priority?: number;
  scope: RateLimitRuleScope;
  matchMethod?: string;
  matchPathPrefix?: string;
  policyId?: string;
  limit: number;
  windowSeconds: number;
};

export function listPolicies(orgId: string, projectId: string) {
  return apiFetch<RateLimitPolicyDto[]>(
    `/v1/organizations/${orgId}/projects/${projectId}/policies`,
  );
}

export function getPolicy(
  orgId: string,
  projectId: string,
  policyId: string,
) {
  return apiFetch<RateLimitPolicyDto>(
    `/v1/organizations/${orgId}/projects/${projectId}/policies/${policyId}`,
  );
}

export function createPolicy(
  orgId: string,
  projectId: string,
  input: CreatePolicyInput,
) {
  return apiFetch<RateLimitPolicyDto>(
    `/v1/organizations/${orgId}/projects/${projectId}/policies`,
    { method: 'POST', body: input },
  );
}

export function updatePolicy(
  orgId: string,
  projectId: string,
  policyId: string,
  input: UpdatePolicyInput,
) {
  return apiFetch<RateLimitPolicyDto>(
    `/v1/organizations/${orgId}/projects/${projectId}/policies/${policyId}`,
    { method: 'PATCH', body: input },
  );
}

export function activatePolicy(
  orgId: string,
  projectId: string,
  policyId: string,
) {
  return apiFetch<RateLimitPolicyDto>(
    `/v1/organizations/${orgId}/projects/${projectId}/policies/${policyId}/activate`,
    { method: 'POST' },
  );
}

export function deactivatePolicy(
  orgId: string,
  projectId: string,
  policyId: string,
) {
  return apiFetch<RateLimitPolicyDto>(
    `/v1/organizations/${orgId}/projects/${projectId}/policies/${policyId}/deactivate`,
    { method: 'POST' },
  );
}

export function setDefaultPolicy(
  orgId: string,
  projectId: string,
  policyId: string,
) {
  return apiFetch<RateLimitPolicyDto>(
    `/v1/organizations/${orgId}/projects/${projectId}/policies/${policyId}/set-default`,
    { method: 'POST' },
  );
}

export function deletePolicy(
  orgId: string,
  projectId: string,
  policyId: string,
) {
  return apiFetch<{ message: string }>(
    `/v1/organizations/${orgId}/projects/${projectId}/policies/${policyId}`,
    { method: 'DELETE' },
  );
}

export function simulatePolicy(
  orgId: string,
  projectId: string,
  input: PolicySimulateRequest,
) {
  return apiFetch<PolicySimulateResult>(
    `/v1/organizations/${orgId}/projects/${projectId}/policies/simulate`,
    { method: 'POST', body: input },
  );
}

export function listRateLimitRules(orgId: string, projectId: string) {
  return apiFetch<RateLimitRuleDto[]>(
    `/v1/organizations/${orgId}/projects/${projectId}/rate-limit-rules`,
  );
}

export function createRateLimitRule(
  orgId: string,
  projectId: string,
  input: CreateRuleInput,
) {
  return apiFetch<RateLimitRuleDto>(
    `/v1/organizations/${orgId}/projects/${projectId}/rate-limit-rules`,
    { method: 'POST', body: input },
  );
}

export function deleteRateLimitRule(
  orgId: string,
  projectId: string,
  ruleId: string,
) {
  return apiFetch<{ message: string }>(
    `/v1/organizations/${orgId}/projects/${projectId}/rate-limit-rules/${ruleId}`,
    { method: 'DELETE' },
  );
}
