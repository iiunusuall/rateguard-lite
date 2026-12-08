import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // A lockfile in the user home directory would otherwise be treated as the
  // workspace root, so tracing and module resolution stay inside this monorepo.
  outputFileTracingRoot: path.join(__dirname, '../..'),
  /* Route compatibility for legacy monitoring URLs is handled by
   * apps/web/src/app/(app)/organizations/[orgId]/projects/[projectId]/monitoring/page.tsx
   * so workspace context can be persisted before redirecting.
   */
};

export default nextConfig;
