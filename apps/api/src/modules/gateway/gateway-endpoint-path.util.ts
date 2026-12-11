/**
 * Canonical proxied endpoint path for Gateway rate-limit ENDPOINT rules
 * and analytics (Phase 10.5.1 / 10.5 Task 1).
 *
 * Gateway mount: `/v1/gateway/:upstreamSlug` and `/v1/gateway/:upstreamSlug/*path`
 * Canonical path excludes the mount prefix and slug — e.g.
 * `/v1/gateway/acme/users/123` → `/users/123`.
 *
 * Dot-segments (`.` / `..`, including single-decode `%2e` forms) are rejected
 * so enforcement, analytics, and `URL` upstream joining cannot diverge.
 * Encoded slashes (`%2F`) are preserved (no double-decode).
 */

export class GatewayEndpointPathError extends Error {
  constructor(readonly code: 'missing_slug' | 'slug_mismatch' | 'unsafe_path') {
    super(`Unable to resolve gateway endpoint path (${code})`);
    this.name = 'GatewayEndpointPathError';
  }
}

const GATEWAY_MOUNT = '/v1/gateway';

/** Strip query/fragment, collapse slashes, bound length — shared with analytics. */
export function normalizeEndpointPath(rawPath: string): string {
  const withoutQuery = (rawPath.split('?')[0] ?? '/').trim() || '/';
  const withoutHash = withoutQuery.split('#')[0] ?? '/';
  const cleaned = withoutHash
    // Strip C0 controls / DEL from untrusted path input.
    // eslint-disable-next-line no-control-regex -- intentional sanitization
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\/{2,}/g, '/')
    .slice(0, 256);
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

/**
 * One percent-decode pass on a single path segment (does not touch `/`).
 * Used only to detect `.` / `..` equivalents — never to rewrite the path.
 */
function decodeSegmentOnce(segment: string): string {
  return segment.replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
}

/** True when a segment is `.` or `..` after at most one percent-decode. */
export function isUnsafeDotSegment(segment: string): boolean {
  if (!segment) return false;
  const once = decodeSegmentOnce(segment);
  if (once === '.' || once === '..') return true;
  // Second decode catches nested encodings that URL.pathname would still leave
  // as a non-dot literal (e.g. %252e → %2e). Those are safe to keep as literals.
  return false;
}

/**
 * Reject paths whose segments would be rewritten by URL pathname resolution.
 * Does not mutate or canonicalize into a different target.
 */
export function assertSafeEndpointPath(path: string): void {
  const normalized = normalizeEndpointPath(path);
  const segments = normalized.split('/');
  for (const segment of segments) {
    if (isUnsafeDotSegment(segment)) {
      throw new GatewayEndpointPathError('unsafe_path');
    }
  }
}

/** Normalize + reject unsafe dot-segments. */
export function canonicalizeEndpointPath(rawPath: string): string {
  const normalized = normalizeEndpointPath(rawPath);
  assertSafeEndpointPath(normalized);
  return normalized;
}

/**
 * Path suffix for upstream join, derived from the same canonical path used
 * for rate-limit matching and analytics (no leading slash; '' for root).
 */
export function endpointPathToUpstreamSuffix(canonicalPath: string): string {
  const path = canonicalizeEndpointPath(canonicalPath);
  if (path === '/') return '';
  return path.startsWith('/') ? path.slice(1) : path;
}

export function isGatewayRequestPath(requestPath: string): boolean {
  const path = normalizeEndpointPath(requestPath);
  return path === GATEWAY_MOUNT || path.startsWith(`${GATEWAY_MOUNT}/`);
}

/** Same joining rules as GatewayController.proxyNested. */
export function gatewayPathSuffixFromParam(
  pathParam: string | string[] | undefined,
): string {
  if (pathParam == null) return '';
  if (Array.isArray(pathParam)) return pathParam.join('/');
  return pathParam;
}

/**
 * Resolve the path used for ENDPOINT matching / analytics / upstream suffix.
 * - Gateway routes → proxied suffix (`/` or `/users/...`)
 * - Other API-key routes → normalized request path
 *
 * Never trusts caller headers. Never returns the internal `/v1/gateway/...` path
 * for a recognized gateway mount when slug resolution fails (throws instead).
 * Rejects ambiguous dot-segment paths.
 */
export function resolveEndpointPathForRequest(input: {
  requestPath: string;
  upstreamSlug?: string | string[];
  pathParam?: string | string[];
}): string {
  const requestPath = normalizeEndpointPath(input.requestPath);

  if (!isGatewayRequestPath(requestPath)) {
    return canonicalizeEndpointPath(requestPath);
  }

  const slugRaw = input.upstreamSlug;
  const slug = Array.isArray(slugRaw) ? slugRaw[0] : slugRaw;
  if (typeof slug !== 'string' || !slug.trim()) {
    throw new GatewayEndpointPathError('missing_slug');
  }
  const trimmedSlug = slug.trim();
  const prefix = `${GATEWAY_MOUNT}/${trimmedSlug}`;
  if (requestPath !== prefix && !requestPath.startsWith(`${prefix}/`)) {
    throw new GatewayEndpointPathError('slug_mismatch');
  }

  // Prefer Nest wildcard param (matches GatewayController forwarding).
  if (input.pathParam !== undefined) {
    const suffix = gatewayPathSuffixFromParam(input.pathParam);
    return canonicalizeEndpointPath(suffix ? `/${suffix}` : '/');
  }

  if (requestPath === prefix) {
    return canonicalizeEndpointPath('/');
  }

  return canonicalizeEndpointPath(requestPath.slice(prefix.length) || '/');
}
