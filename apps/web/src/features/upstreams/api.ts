import type { UpstreamDto } from '@rateguard/shared';
import { apiFetch } from '@/lib/api';

export type CreateUpstreamInput = {
  name: string;
  slug?: string;
  baseUrl: string;
  connectTimeoutMs?: number;
  metadata?: Record<string, unknown>;
  bearerToken?: string;
};

export type UpdateUpstreamInput = Partial<
  Omit<CreateUpstreamInput, 'bearerToken'>
> & {
  metadata?: Record<string, unknown> | null;
  bearerToken?: string;
  clearBearerAuth?: boolean;
};

export function listUpstreams(orgId: string, projectId: string) {
  return apiFetch<UpstreamDto[]>(
    `/v1/organizations/${orgId}/projects/${projectId}/upstreams`,
  );
}

export function createUpstream(
  orgId: string,
  projectId: string,
  input: CreateUpstreamInput,
) {
  return apiFetch<UpstreamDto>(
    `/v1/organizations/${orgId}/projects/${projectId}/upstreams`,
    { method: 'POST', body: input },
  );
}

export function updateUpstream(
  orgId: string,
  projectId: string,
  upstreamId: string,
  input: UpdateUpstreamInput,
) {
  return apiFetch<UpstreamDto>(
    `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${upstreamId}`,
    { method: 'PATCH', body: input },
  );
}

export function activateUpstream(
  orgId: string,
  projectId: string,
  upstreamId: string,
) {
  return apiFetch<UpstreamDto>(
    `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${upstreamId}/activate`,
    { method: 'POST' },
  );
}

export function deactivateUpstream(
  orgId: string,
  projectId: string,
  upstreamId: string,
) {
  return apiFetch<UpstreamDto>(
    `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${upstreamId}/deactivate`,
    { method: 'POST' },
  );
}

export function deleteUpstream(
  orgId: string,
  projectId: string,
  upstreamId: string,
) {
  return apiFetch<{ message: string }>(
    `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${upstreamId}`,
    { method: 'DELETE' },
  );
}

export type UpstreamHealthCheckResult = {
  healthStatus: UpstreamDto['healthStatus'];
  lastHealthCheckAt: string;
  lastHealthSuccessAt: string | null;
  lastHealthFailureAt: string | null;
  lastHealthLatencyMs: number | null;
  lastHealthStatusCode: number | null;
  lastHealthError: string | null;
};

export function runUpstreamHealthCheck(
  orgId: string,
  projectId: string,
  upstreamId: string,
) {
  return apiFetch<UpstreamHealthCheckResult>(
    `/v1/organizations/${orgId}/projects/${projectId}/upstreams/${upstreamId}/health-check`,
    { method: 'POST' },
  );
}
