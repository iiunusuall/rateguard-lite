import type { ProjectDto } from '@rateguard/shared';
import { apiFetch } from '@/lib/api';

export function listProjects(orgId: string) {
  return apiFetch<ProjectDto[]>(`/v1/organizations/${orgId}/projects`);
}

export function createProject(
  orgId: string,
  input: { name: string; slug?: string },
) {
  return apiFetch<ProjectDto>(`/v1/organizations/${orgId}/projects`, {
    method: 'POST',
    body: input,
  });
}

export function getProject(orgId: string, projectId: string) {
  return apiFetch<ProjectDto>(
    `/v1/organizations/${orgId}/projects/${projectId}`,
  );
}
