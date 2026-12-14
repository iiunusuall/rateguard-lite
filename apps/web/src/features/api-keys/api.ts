import type { ApiKeyCreated, ApiKeyPublic } from '@rateguard/shared';
import { apiFetch } from '@/lib/api';

export function listApiKeys(orgId: string, projectId: string) {
  return apiFetch<ApiKeyPublic[]>(
    `/v1/organizations/${orgId}/projects/${projectId}/api-keys`,
  );
}

export function createApiKey(
  orgId: string,
  projectId: string,
  input: {
    name: string;
    requestsPerMinute?: number;
    requestsPerDay?: number;
    expiresAt?: string;
  },
) {
  return apiFetch<ApiKeyCreated>(
    `/v1/organizations/${orgId}/projects/${projectId}/api-keys`,
    { method: 'POST', body: input },
  );
}

export function revokeApiKey(orgId: string, projectId: string, id: string) {
  return apiFetch<ApiKeyPublic>(
    `/v1/organizations/${orgId}/projects/${projectId}/api-keys/${id}/revoke`,
    { method: 'POST' },
  );
}

export function rotateApiKey(orgId: string, projectId: string, id: string) {
  return apiFetch<ApiKeyCreated>(
    `/v1/organizations/${orgId}/projects/${projectId}/api-keys/${id}/rotate`,
    { method: 'POST' },
  );
}
