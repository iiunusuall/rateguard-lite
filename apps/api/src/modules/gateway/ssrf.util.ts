import { lookup } from 'dns/promises';
import { isIP } from 'net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
]);

export class UnsafeUpstreamUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeUpstreamUrlError';
  }
}

export type ValidateUpstreamUrlOptions = {
  /** When true, loopback destinations are allowed (automated tests only). */
  allowLoopback?: boolean;
};

export type ResolvedAddress = {
  address: string;
  family: 4 | 6;
};

export type SafeResolvedUpstream = {
  url: URL;
  /** Addresses that passed SSRF policy; use these for the TCP connection. */
  addresses: ResolvedAddress[];
};

/** Strip brackets from IPv6 URL hostnames such as `[::1]`. */
export function normalizeIpHostname(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

function parseIpv4(hostname: string): number[] | null {
  const normalized = normalizeIpHostname(hostname);
  if (!isIP(normalized) || normalized.includes(':')) return null;
  return normalized.split('.').map((part) => Number(part));
}

export function isLoopbackIp(hostname: string): boolean {
  const lower = normalizeIpHostname(hostname).toLowerCase();
  if (lower === '::1' || lower === '0:0:0:0:0:0:0:1') return true;
  if (lower.startsWith('::ffff:')) {
    return isLoopbackIp(lower.slice('::ffff:'.length));
  }
  const parts = parseIpv4(hostname);
  if (!parts || parts.length !== 4 || parts.some((n) => Number.isNaN(n))) {
    return false;
  }
  return parts[0] === 127;
}

export function isPrivateOrReservedIp(hostname: string): boolean {
  const lower = normalizeIpHostname(hostname).toLowerCase();
  if (isLoopbackIp(hostname)) return true;
  if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
    return true;
  }
  if (lower.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(lower.slice('::ffff:'.length));
  }

  const parts = parseIpv4(hostname);
  if (!parts || parts.length !== 4 || parts.some((n) => Number.isNaN(n))) {
    return false;
  }
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function assertAddressAllowed(
  addressOrHostname: string,
  options: ValidateUpstreamUrlOptions,
) {
  if (!isPrivateOrReservedIp(addressOrHostname)) {
    return;
  }
  if (options.allowLoopback && isLoopbackIp(addressOrHostname)) {
    return;
  }
  throw new UnsafeUpstreamUrlError('Upstream IP address is not allowed');
}

function toResolvedAddress(address: string): ResolvedAddress {
  const normalized = normalizeIpHostname(address);
  const version = isIP(normalized);
  if (version !== 4 && version !== 6) {
    throw new UnsafeUpstreamUrlError('Upstream hostname resolved to an invalid address');
  }
  return { address: normalized, family: version };
}

export function assertSafeUpstreamUrlSyntax(
  rawUrl: string,
  options: ValidateUpstreamUrlOptions = {},
): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new UnsafeUpstreamUrlError('Upstream baseUrl must be a valid absolute URL');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UnsafeUpstreamUrlError('Upstream baseUrl must use http or https');
  }

  if (url.username || url.password) {
    throw new UnsafeUpstreamUrlError(
      'Upstream baseUrl must not include embedded credentials',
    );
  }

  const hostname = url.hostname.toLowerCase();
  if (!hostname) {
    throw new UnsafeUpstreamUrlError('Upstream baseUrl must include a hostname');
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local')
  ) {
    if (!(options.allowLoopback && (hostname === 'localhost' || hostname.endsWith('.localhost')))) {
      throw new UnsafeUpstreamUrlError('Upstream hostname is not allowed');
    }
  }

  const ipHost = normalizeIpHostname(hostname);
  if (isIP(ipHost)) {
    assertAddressAllowed(ipHost, options);
  }

  return url;
}

/**
 * Resolve DNS (when needed), reject if any record is forbidden, and return the
 * URL plus the validated address list for IP-pinned connections.
 */
export async function resolveAndValidateUpstreamUrl(
  rawUrl: string,
  options: ValidateUpstreamUrlOptions = {},
): Promise<SafeResolvedUpstream> {
  const url = assertSafeUpstreamUrlSyntax(rawUrl, options);
  const hostname = normalizeIpHostname(url.hostname);

  if (isIP(hostname)) {
    assertAddressAllowed(hostname, options);
    return { url, addresses: [toResolvedAddress(hostname)] };
  }

  let addresses: Array<{ address: string; family?: number }>;
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new UnsafeUpstreamUrlError('Upstream hostname could not be resolved');
  }

  if (addresses.length === 0) {
    throw new UnsafeUpstreamUrlError('Upstream hostname could not be resolved');
  }

  const validated: ResolvedAddress[] = [];
  for (const entry of addresses) {
    try {
      assertAddressAllowed(entry.address, options);
      validated.push(toResolvedAddress(entry.address));
    } catch {
      throw new UnsafeUpstreamUrlError(
        'Upstream hostname resolves to a private or reserved address',
      );
    }
  }

  return { url, addresses: validated };
}

/** @deprecated Prefer resolveAndValidateUpstreamUrl for connection pinning. */
export async function assertSafeUpstreamUrl(
  rawUrl: string,
  options: ValidateUpstreamUrlOptions = {},
): Promise<URL> {
  const resolved = await resolveAndValidateUpstreamUrl(rawUrl, options);
  return resolved.url;
}

export function joinUpstreamUrl(baseUrl: string, pathSuffix: string, query: string): string {
  const base = new URL(baseUrl);
  const normalizedBasePath = base.pathname.replace(/\/+$/, '');
  const suffix = pathSuffix.replace(/^\/+/, '');
  base.pathname = suffix
    ? `${normalizedBasePath}/${suffix}`.replace(/\/{2,}/g, '/')
    : normalizedBasePath || '/';
  base.search = query ? (query.startsWith('?') ? query : `?${query}`) : '';
  return base.toString();
}
