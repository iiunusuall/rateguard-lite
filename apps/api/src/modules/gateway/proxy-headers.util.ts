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

/** Never forward RateGuard credentials or browser session cookies upstream. */
const BLOCKED_REQUEST = new Set(['x-api-key', 'cookie', 'set-cookie']);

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
): Record<string, string> {
  const headers: Record<string, string> = {};

  for (const [rawName, value] of Object.entries(incoming)) {
    if (value == null) continue;
    const name = rawName.toLowerCase();
    if (HOP_BY_HOP.has(name) || BLOCKED_REQUEST.has(name)) {
      continue;
    }
    if (name.startsWith('proxy-')) {
      continue;
    }
    headers[name] = Array.isArray(value) ? value.join(', ') : String(value);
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
