import type { HealthResponse } from '@rateguard/shared';
import { apiFetch } from '@/lib/api';

export function fetchHealth() {
  return apiFetch<HealthResponse>('/v1/health');
}
