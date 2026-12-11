import { normalizeEndpointPath } from '../gateway/gateway-endpoint-path.util';

/**
 * Segment-aware path prefix matching for ENDPOINT rules (enforcement + simulation).
 *
 * Contract:
 * - `/` matches every path.
 * - `/users` matches `/users` and `/users/123`.
 * - `/users` does **not** match `/users-admin`.
 * - `/api` does **not** match `/apiv2`.
 * - Trailing slashes on prefix/path (except root) are ignored for comparison.
 */
export function stripTrailingSlashes(path: string): string {
  if (path.length <= 1) return path || '/';
  return path.replace(/\/+$/, '') || '/';
}

export function matchEndpointPathPrefix(
  path: string,
  matchPathPrefix: string,
): boolean {
  const normalizedPath = stripTrailingSlashes(normalizeEndpointPath(path));
  const prefix = stripTrailingSlashes(
    normalizeEndpointPath(matchPathPrefix || '/'),
  );

  if (prefix === '/') {
    return true;
  }
  if (normalizedPath === prefix) {
    return true;
  }
  return normalizedPath.startsWith(`${prefix}/`);
}
