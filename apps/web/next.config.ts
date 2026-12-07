import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  /* Route compatibility for legacy monitoring URLs is handled by
   * apps/web/src/app/(app)/organizations/[orgId]/projects/[projectId]/monitoring/page.tsx
   * so workspace context can be persisted before redirecting.
   */
};

export default nextConfig;
