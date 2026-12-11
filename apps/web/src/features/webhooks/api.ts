import type {
  ProjectWebhookDto,
  ProjectWebhookSecretDto,
  WebhookDeliveryAttemptDto,
  WebhookEventCategory,
} from '@rateguard/shared';
import { apiFetch } from '@/lib/api';

export type UpsertWebhookInput = {
  url: string;
  eventCategories: WebhookEventCategory[];
  enabled?: boolean;
};

export function getProjectWebhook(orgId: string, projectId: string) {
  return apiFetch<ProjectWebhookDto | null>(
    `/v1/organizations/${orgId}/projects/${projectId}/webhooks`,
  );
}

export function upsertProjectWebhook(
  orgId: string,
  projectId: string,
  input: UpsertWebhookInput,
) {
  return apiFetch<ProjectWebhookDto | ProjectWebhookSecretDto>(
    `/v1/organizations/${orgId}/projects/${projectId}/webhooks`,
    { method: 'PUT', body: input },
  );
}

export function updateProjectWebhook(
  orgId: string,
  projectId: string,
  input: Partial<UpsertWebhookInput>,
) {
  return apiFetch<ProjectWebhookDto>(
    `/v1/organizations/${orgId}/projects/${projectId}/webhooks`,
    { method: 'PATCH', body: input },
  );
}

export function rotateWebhookSecret(orgId: string, projectId: string) {
  return apiFetch<ProjectWebhookSecretDto>(
    `/v1/organizations/${orgId}/projects/${projectId}/webhooks/rotate-secret`,
    { method: 'POST' },
  );
}

export function testProjectWebhook(orgId: string, projectId: string) {
  return apiFetch<{ success: boolean; statusCode: number | null }>(
    `/v1/organizations/${orgId}/projects/${projectId}/webhooks/test`,
    { method: 'POST' },
  );
}

export function listWebhookDeliveries(orgId: string, projectId: string) {
  return apiFetch<WebhookDeliveryAttemptDto[]>(
    `/v1/organizations/${orgId}/projects/${projectId}/webhooks/deliveries`,
  );
}

export function deleteProjectWebhook(orgId: string, projectId: string) {
  return apiFetch<{ success: boolean }>(
    `/v1/organizations/${orgId}/projects/${projectId}/webhooks`,
    { method: 'DELETE' },
  );
}
