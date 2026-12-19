import type { IncomingHttpHeaders } from 'http';

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

/**
 * Never forward RateGuard credentials, browser session cookies, or the caller's
 * Authorization (RG-2026-10). Upstream auth must be applied only via
 * {@link BuildUpstreamHeadersOptions.configuredAuthorization}.
 */
const BLOCKED_REQUEST = new Set([
  'x-api-key',
  'cookie',
  'set-cookie',
  'authorization',
  'forwarded',
  'x-real-ip',
]);

export type BuildUpstreamHeadersOptions = {
  /**
   * Explicit Authorization value configured for the upstream by RateGuard.
   * Never sourced from the inbound request. Caller Authorization cannot override this.
   */
  configuredAuthorization?: string;
  /** Client IP resolved by RateGuard (respects trusted-proxy configuration). */
  clientIp?: string;
  /** Request protocol as seen by RateGuard after trusted-proxy handling. */
  forwardedProto?: string;
  /** Host as seen by RateGuard after trusted-proxy handling. */
  forwardedHost?: string;
};

function isUntrustedForwardedHeader(name: string): boolean {
  return name === 'forwarded' || name === 'x-real-ip' || name.startsWith('x-forwarded-');
}

function trustedHeaderValue(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Upstream rate-limit headers use the same names as RateGuard's own limits.
 * Copying them would hide the policy that actually allowed the request.
 */
function isUpstreamRateLimitHeader(name: string): boolean {
  return (
    name === 'retry-after' ||
    name.startsWith('ratelimit-') ||
    name.startsWith('x-ratelimit-')
  );
}

export function buildUpstreamRequestHeaders(
  incoming: IncomingHttpHeaders,
  options?: BuildUpstreamHeadersOptions,
): Record<string, string> {
  const headers: Record<string, string> = {};

  for (const [rawName, value] of Object.entries(incoming)) {
    if (value == null) continue;
    const name = rawName.toLowerCase();
    if (HOP_BY_HOP.has(name) || BLOCKED_REQUEST.has(name)) {
      continue;
    }
    if (name.startsWith('proxy-') || isUntrustedForwardedHeader(name)) {
      continue;
    }
    headers[name] = Array.isArray(value) ? value.join(', ') : String(value);
  }

  const configured = options?.configuredAuthorization?.trim();
  if (configured) {
    // Always applied after the inbound pass so caller Authorization cannot win.
    headers.authorization = configured;
  }

  const clientIp = trustedHeaderValue(options?.clientIp);
  if (clientIp) {
    headers['x-forwarded-for'] = clientIp;
    headers['x-real-ip'] = clientIp;
  }
  const forwardedProto = trustedHeaderValue(options?.forwardedProto);
  if (forwardedProto) {
    headers['x-forwarded-proto'] = forwardedProto;
  }
  const forwardedHost = trustedHeaderValue(options?.forwardedHost);
  if (forwardedHost) {
    headers['x-forwarded-host'] = forwardedHost;
  }

  return headers;
}

export function filterUpstreamResponseHeaders(
  headers: Headers,
): Record<string, string> {
  const filtered: Record<string, string> = {};
  headers.forEach((value, name) => {
    const lower = name.toLowerCase();
    if (
      HOP_BY_HOP.has(lower) ||
      lower === 'set-cookie' ||
      isUpstreamRateLimitHeader(lower)
    ) {
      return;
    }
    filtered[name] = value;
  });
  return filtered;
}
