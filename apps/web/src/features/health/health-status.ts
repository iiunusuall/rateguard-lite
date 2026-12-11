import type { HealthCheckState, HealthStatus } from '@rateguard/shared';

export type PlatformHealthViewState =
  | 'loading'
  | 'unavailable'
  | 'operational'
  | 'degraded';

export function resolvePlatformHealthViewState(input: {
  isLoading: boolean;
  isError: boolean;
  status?: HealthStatus;
}): PlatformHealthViewState {
  // Prefer last known status over a transient refetch failure so we never
  // invent "healthy" and never hide a previously observed degraded state.
  if (input.status === 'ok') return 'operational';
  if (input.status === 'degraded') return 'degraded';
  if (input.isLoading) return 'loading';
  if (input.isError || !input.status) return 'unavailable';
  return 'unavailable';
}

export function healthCheckIsUp(state: HealthCheckState): boolean {
  return state === 'up';
}

export function overallBadgeVariant(
  status: HealthStatus,
): 'success' | 'warning' {
  return status === 'ok' ? 'success' : 'warning';
}

export function checkBadgeVariant(
  state: HealthCheckState,
): 'success' | 'danger' {
  return state === 'up' ? 'success' : 'danger';
}
