'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchOpsStatus } from '@/features/health/api';

export function useOpsStatus() {
  return useQuery({
    queryKey: ['ops-status'],
    queryFn: fetchOpsStatus,
    staleTime: 15_000,
  });
}
