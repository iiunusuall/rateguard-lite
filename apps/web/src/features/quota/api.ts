import { apiFetch } from '@/lib/api';
import type { ApiKeyUsageDto } from '@rateguard/shared';
import type { ProjectUsageOverview } from './types';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

export function clampUsagePageSize(pageSize: number): number {
  if (!Number.isFinite(pageSize) || pageSize < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(Math.floor(pageSize), MAX_PAGE_SIZE);
}

export function fetchProjectUsageOverview(
  orgId: string,
  projectId: string,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE,
) {
  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const safeSize = clampUsagePageSize(pageSize);
  return apiFetch<ProjectUsageOverview>(
    `/v1/organizations/${orgId}/projects/${projectId}/usage/overview?page=${safePage}&pageSize=${safeSize}`,
  );
}

export function fetchApiKeyUsage(apiKeyId: string) {
  return apiFetch<ApiKeyUsageDto>(`/v1/api-keys/${apiKeyId}/usage`);
}

export { DEFAULT_PAGE_SIZE as USAGE_DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE as USAGE_MAX_PAGE_SIZE };
