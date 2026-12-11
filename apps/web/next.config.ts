import path from 'node:path';
import type { NextConfig } from 'next';
import {
  buildV1ApiRewrites,
  resolveApiProxyOriginForNextConfig,
} from './src/lib/api-proxy-origin';

const apiProxyOrigin = resolveApiProxyOriginForNextConfig({
  vercel: process.env.VERCEL,
  rateguardApiProxyOrigin: process.env.RATEGUARD_API_PROXY_ORIGIN,
});

const nextConfig: NextConfig = {
  // A lockfile in the user home directory would otherwise be treated as the
  // workspace root, so tracing and module resolution stay inside this monorepo.
  outputFileTracingRoot: path.join(__dirname, '../..'),
  /* Route compatibility for legacy monitoring URLs is handled by
   * apps/web/src/app/(app)/organizations/[orgId]/projects/[projectId]/monitoring/page.tsx
   * so workspace context can be persisted before redirecting.
   */
  /**
   * Same-origin `/v1/*` → fixed Render API origin (RATEGUARD_API_PROXY_ORIGIN).
   * Destination is config-only, never request-derived. Browser keeps the Vercel
   * URL; this is a rewrite, not a redirect. Required when VERCEL=1.
   */
  async rewrites() {
    return buildV1ApiRewrites(apiProxyOrigin);
  },
};

export default nextConfig;
