'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from '@/features/health/api';

export const PLATFORM_HEALTH_QUERY_KEY = ['health'] as const;

export function usePlatformHealth() {
  return useQuery({
    queryKey: PLATFORM_HEALTH_QUERY_KEY,
    queryFn: fetchHealth,
    // Health is shared by dashboard strip + Health Center; keep brief freshness
    // without a polling loop that needs manual cleanup.
    staleTime: 15_000,
  });
}
