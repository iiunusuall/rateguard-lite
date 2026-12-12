import type { HealthResponse, OpsStatusResponse } from '@rateguard/shared';
import { apiFetch } from '@/lib/api';

export function fetchHealth() {
  return apiFetch<HealthResponse>('/v1/health');
}

export function fetchOpsStatus() {
  return apiFetch<OpsStatusResponse>('/v1/ops/status');
}
