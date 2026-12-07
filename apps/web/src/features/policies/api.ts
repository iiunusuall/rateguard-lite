import type { RateLimitPolicyDto } from '@rateguard/shared';
import { apiFetch } from '@/lib/api';

export type CreatePolicyInput = {
  name: string;
  description?: string;
  shortLimit: number;
  shortWindowSeconds: number;
  longLimit: number;
  longWindowSeconds: number;
  isDefault?: boolean;
};

export type UpdatePolicyInput = Partial<
  Omit<CreatePolicyInput, 'isDefault'>
> & {
  description?: string | null;
};

export function listPolicies(orgId: string, projectId: string) {
  return apiFetch<RateLimitPolicyDto[]>(
    `/v1/organizations/${orgId}/projects/${projectId}/policies`,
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
