import { isIPv4, isIPv6 } from 'node:net';

/**
 * Fail-closed production network / CORS / proxy-trust guards.
 * Pure functions so unit tests can cover startup policy without booting Nest.
 */

export class UnsafeProductionConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeProductionConfigError';
  }
}

/** Express-recognized named ranges. Semantics unchanged (broad by design). */
const NAMED_TRUSTED_PROXY = new Set(['loopback', 'linklocal', 'uniquelocal']);

/**
 * Conservative floors for TRUSTED_PROXIES CIDRs (RG-2026-07 / L1).
 * IPv4 /8 keeps documented private ranges (e.g. 10.0.0.0/8). Shorter prefixes
 * (including /0 and /1) are rejected. IPv6 floor rejects /0–/15 including /1.
 */
export const MIN_TRUSTED_IPV4_PREFIX = 8;
export const MIN_TRUSTED_IPV6_PREFIX = 16;

const IPV4_FULL_END = 0xffff_ffffn;
const IPV6_FULL_END = (1n << 128n) - 1n;
/** ::ffff:0:0 — start of the IPv4-mapped IPv6 window (/96). */
const IPV4_MAPPED_START = 0xffffn << 32n;
const IPV4_MAPPED_END = IPV4_MAPPED_START + IPV4_FULL_END;

type IpRange = { start: bigint; end: bigint };

type CanonicalProxyEntry =
  | { kind: 'ipv4'; canonical: string; prefix: number; range: IpRange }
  | { kind: 'ipv6'; canonical: string; prefix: number; range: IpRange };

/**
 * Parse TRUSTED_PROXIES (comma-separated IPs, CIDRs, or Express named ranges).
 */
export function parseTrustedProxies(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) {
    return [];
  }
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * TRUST_PROXY=true is unsafe without an explicit proxy allowlist (RG-2026-07).
 * Returns the canonical allowlist for Express when trust is enabled; otherwise [].
 */
export function assertSafeTrustProxyConfiguration(
  _nodeEnv: string,
  trustProxy: string | undefined,
  trustedProxiesRaw: string | undefined,
): string[] {
  if (trustProxy !== 'true') {
    return [];
  }
  const proxies = parseTrustedProxies(trustedProxiesRaw);
  if (proxies.length === 0) {
    throw new UnsafeProductionConfigError(
      'TRUST_PROXY=true requires TRUSTED_PROXIES (comma-separated proxy IPs or CIDRs). A bare boolean / hop count is not accepted because untrusted clients can forge X-Forwarded-For.',
    );
  }
  return canonicalizeTrustedProxyEntries(proxies);
}

/**
 * Validate TRUSTED_PROXIES and return the canonical allowlist for Express.
 * IPv4-mapped IPv6 literals are rewritten to dotted IPv4 so proxy-addr and
 * our floors share the same semantics (H1 / RG-2026-07).
 */
export function canonicalizeTrustedProxyEntries(entries: string[]): string[] {
  const ipv4Ranges: IpRange[] = [];
  const ipv6Ranges: IpRange[] = [];
  const canonical: string[] = [];

  for (const entry of entries) {
    const lower = entry.toLowerCase();
    if (lower === '*') {
      throw new UnsafeProductionConfigError(
        `TRUSTED_PROXIES entry "${entry}" trusts all clients and is not allowed`,
      );
    }
    if (NAMED_TRUSTED_PROXY.has(lower)) {
      canonical.push(lower);
      continue;
    }

    const parsed = canonicalizeTrustedProxyEntry(entry);
    if (!parsed) {
      throw new UnsafeProductionConfigError(
        `TRUSTED_PROXIES entry "${entry}" is not a valid IP, CIDR, or Express named range (loopback|linklocal|uniquelocal)`,
      );
    }

    if (parsed.kind === 'ipv4') {
      if (parsed.prefix < MIN_TRUSTED_IPV4_PREFIX) {
        throw new UnsafeProductionConfigError(
          `TRUSTED_PROXIES entry "${entry}" is too broad (IPv4 prefix must be /${MIN_TRUSTED_IPV4_PREFIX} or longer; host IPs and ranges such as 10.0.0.0/8 are allowed)`,
        );
      }
      ipv4Ranges.push(parsed.range);
      canonical.push(parsed.canonical);
      continue;
    }

    if (parsed.prefix < MIN_TRUSTED_IPV6_PREFIX) {
      throw new UnsafeProductionConfigError(
        `TRUSTED_PROXIES entry "${entry}" is too broad (IPv6 prefix must be /${MIN_TRUSTED_IPV6_PREFIX} or longer)`,
      );
    }
    ipv6Ranges.push(parsed.range);
    canonical.push(parsed.canonical);
  }

  if (rangesCoverFullSpace(ipv4Ranges, IPV4_FULL_END)) {
    throw new UnsafeProductionConfigError(
      'TRUSTED_PROXIES entries collectively cover the entire IPv4 address space and are not allowed',
    );
  }
  if (rangesCoverFullSpace(ipv6Ranges, IPV6_FULL_END)) {
    throw new UnsafeProductionConfigError(
      'TRUSTED_PROXIES entries collectively cover the entire IPv6 address space and are not allowed',
    );
  }

  return canonical;
}

function canonicalizeTrustedProxyEntry(
  entry: string,
): CanonicalProxyEntry | null {
  let raw = entry.trim();
  if (raw.startsWith('[') && raw.includes(']')) {
    const close = raw.indexOf(']');
    const host = raw.slice(1, close);
    const rest = raw.slice(close + 1);
    raw = rest.startsWith('/') ? `${host}${rest}` : host;
  }

  const slash = raw.lastIndexOf('/');
  const address = slash === -1 ? raw : raw.slice(0, slash);
  const prefixToken = slash === -1 ? null : raw.slice(slash + 1);

  if (isIPv4(address)) {
    const prefix = prefixToken === null ? 32 : Number.parseInt(prefixToken, 10);
    if (
      !Number.isInteger(prefix) ||
      prefix < 0 ||
      prefix > 32 ||
      (prefixToken !== null && !/^\d{1,2}$/.test(prefixToken))
    ) {
      return null;
    }
    const range = ipv4CidrRange(address, prefix);
    if (!range) {
      return null;
    }
    return {
      kind: 'ipv4',
      prefix,
      range,
      canonical: formatIpv4Canonical(Number(range.start), prefix),
    };
  }

  const prefix = prefixToken === null ? 128 : Number.parseInt(prefixToken, 10);
  if (
    !Number.isInteger(prefix) ||
    prefix < 0 ||
    prefix > 128 ||
    (prefixToken !== null && !/^\d{1,3}$/.test(prefixToken))
  ) {
    return null;
  }

  const addr = ipv6ToBigInt(address);
  if (addr === null) {
    return null;
  }
  const range = ipv6CidrRangeFromAddr(addr, prefix);
  if (!range) {
    return null;
  }

  // Numeric detection: any form whose network lies entirely in ::ffff:0:0/96
  // with prefix ≥ 96 is canonicalized to dotted IPv4 (H1).
  if (
    prefix >= 96 &&
    range.start >= IPV4_MAPPED_START &&
    range.end <= IPV4_MAPPED_END
  ) {
    const v4Prefix = prefix - 96;
    const v4Addr = Number(range.start & IPV4_FULL_END);
    const v4Range = ipv4CidrRangeFromInt(v4Addr, v4Prefix);
    if (!v4Range) {
      return null;
    }
    return {
      kind: 'ipv4',
      prefix: v4Prefix,
      range: v4Range,
      canonical: formatIpv4Canonical(Number(v4Range.start), v4Prefix),
    };
  }

  const intersectsMapped = rangesIntersect(
    range,
    IPV4_MAPPED_START,
    IPV4_MAPPED_END,
  );

  // Over-broad IPv6 (/0–/15): let the caller emit the existing floor error
  // even when the range also covers the mapped window.
  if (prefix < MIN_TRUSTED_IPV6_PREFIX) {
    return {
      kind: 'ipv6',
      prefix,
      range,
      canonical:
        prefix === 128
          ? formatIpv6Canonical(addr)
          : `${formatIpv6Canonical(networkAddr(addr, prefix))}/${prefix}`,
    };
  }

  // Prefixes shorter than /96 that touch the mapped window are ambiguous:
  // Express may treat them as trusting IPv4 peers. Reject rather than guess.
  if (prefix < 96 && intersectsMapped) {
    throw new UnsafeProductionConfigError(
      `TRUSTED_PROXIES entry "${entry}" overlaps the IPv4-mapped IPv6 range (::ffff:0:0/96) with a prefix shorter than /96 and is not allowed`,
    );
  }

  if (intersectsMapped) {
    throw new UnsafeProductionConfigError(
      `TRUSTED_PROXIES entry "${entry}" partially overlaps the IPv4-mapped IPv6 range and is not allowed`,
    );
  }

  return {
    kind: 'ipv6',
    prefix,
    range,
    canonical:
      prefix === 128
        ? formatIpv6Canonical(addr)
        : `${formatIpv6Canonical(networkAddr(addr, prefix))}/${prefix}`,
  };
}

function ipv4ToInt(ip: string): number | null {
  if (!isIPv4(ip)) {
    return null;
  }
  const octets = ip.split('.').map((part) => Number(part));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return (
    (((octets[0] << 24) >>> 0) +
      (octets[1] << 16) +
      (octets[2] << 8) +
      octets[3]) >>>
    0
  );
}

function ipv4CidrRange(ip: string, prefix: number): IpRange | null {
  const addr = ipv4ToInt(ip);
  if (addr === null) {
    return null;
  }
  return ipv4CidrRangeFromInt(addr, prefix);
}

function ipv4CidrRangeFromInt(addr: number, prefix: number): IpRange | null {
  if (prefix < 0 || prefix > 32) {
    return null;
  }
  const mask = prefix === 0 ? 0 : (0xffff_ffff << (32 - prefix)) >>> 0;
  const start = (addr & mask) >>> 0;
  const size = prefix === 32 ? 1 : 2 ** (32 - prefix);
  const end = (start + size - 1) >>> 0;
  return { start: BigInt(start), end: BigInt(end) };
}

function formatIpv4Canonical(addr: number, prefix: number): string {
  const a = (addr >>> 24) & 0xff;
  const b = (addr >>> 16) & 0xff;
  const c = (addr >>> 8) & 0xff;
  const d = addr & 0xff;
  const host = `${a}.${b}.${c}.${d}`;
  return prefix === 32 ? host : `${host}/${prefix}`;
}

function networkAddr(addr: bigint, prefix: number): bigint {
  const hostBits = BigInt(128 - prefix);
  const mask = prefix === 0 ? 0n : (IPV6_FULL_END << hostBits) & IPV6_FULL_END;
  return addr & mask;
}

function formatIpv6Canonical(addr: bigint): string {
  const groups: string[] = [];
  for (let i = 7; i >= 0; i -= 1) {
    const group = Number((addr >> BigInt(i * 16)) & 0xffffn);
    groups.push(group.toString(16));
  }
  // Compress the longest run of zeros (RFC 5952-ish; sufficient for allowlists).
  let bestStart = -1;
  let bestLen = 0;
  let runStart = -1;
  let runLen = 0;
  for (let i = 0; i <= 8; i += 1) {
    if (i < 8 && groups[i] === '0') {
      if (runStart === -1) {
        runStart = i;
        runLen = 1;
      } else {
        runLen += 1;
      }
    } else {
      if (runLen > bestLen) {
        bestStart = runStart;
        bestLen = runLen;
      }
      runStart = -1;
      runLen = 0;
    }
  }
  if (bestLen < 2) {
    return groups.join(':');
  }
  const head = groups.slice(0, bestStart).join(':');
  const tail = groups.slice(bestStart + bestLen).join(':');
  return `${head}::${tail}`;
}

/**
 * Parse IPv6 (including dotted/hex IPv4-mapped forms) to a 128-bit BigInt.
 * Numeric detection of ::ffff:0:0/96 does not depend on textual `::ffff:` shape.
 */
function ipv6ToBigInt(address: string): bigint | null {
  let ip = address.toLowerCase();
  if (ip.startsWith('[') && ip.endsWith(']')) {
    ip = ip.slice(1, -1);
  }

  // Rewrite trailing dotted-quad into two hextets so one expander covers
  // ::ffff:10.1.2.3 and 0:0:0:0:0:ffff:10.1.2.3 alike.
  const dottedTail = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (dottedTail) {
    const v4 = ipv4ToInt(dottedTail[2]);
    if (v4 === null) {
      return null;
    }
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    ip = `${dottedTail[1]}${hi}:${lo}`;
  }

  if (!isIPv6(ip) && !/^[0-9a-f:]+$/i.test(ip)) {
    return null;
  }

  const halves = ip.split('::');
  if (halves.length > 2) {
    return null;
  }
  const head: string[] = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const tail: string[] =
    halves.length === 2 && halves[1]
      ? halves[1].split(':').filter(Boolean)
      : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) {
    return null;
  }
  const zeros: string[] =
    halves.length === 2 ? Array.from({ length: missing }, () => '0') : [];
  const groups: string[] = [...head, ...zeros, ...tail];
  if (groups.length !== 8) {
    return null;
  }

  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) {
      return null;
    }
    value = (value << 16n) + BigInt(Number.parseInt(group, 16));
  }
  return value;
}

function ipv6CidrRangeFromAddr(addr: bigint, prefix: number): IpRange | null {
  if (prefix < 0 || prefix > 128) {
    return null;
  }
  const hostBits = BigInt(128 - prefix);
  const mask = prefix === 0 ? 0n : (IPV6_FULL_END << hostBits) & IPV6_FULL_END;
  const start = addr & mask;
  const end = start + (1n << hostBits) - 1n;
  return { start, end };
}

function rangesIntersect(
  range: IpRange,
  windowStart: bigint,
  windowEnd: bigint,
): boolean {
  return range.start <= windowEnd && range.end >= windowStart;
}

function rangesCoverFullSpace(ranges: IpRange[], fullEnd: bigint): boolean {
  if (ranges.length === 0) {
    return false;
  }
  const sorted = [...ranges].sort((a, b) =>
    a.start < b.start ? -1 : a.start > b.start ? 1 : 0,
  );

  let curStart = sorted[0].start;
  let curEnd = sorted[0].end;
  for (let i = 1; i < sorted.length; i += 1) {
    const next = sorted[i];
    if (next.start <= curEnd + 1n) {
      if (next.end > curEnd) {
        curEnd = next.end;
      }
      continue;
    }
    if (curStart === 0n && curEnd >= fullEnd) {
      return true;
    }
    curStart = next.start;
    curEnd = next.end;
  }
  return curStart === 0n && curEnd >= fullEnd;
}

/**
 * Value for Express `app.set('trust proxy', …)`.
 * Returns false when forwarding must not influence req.ip.
 */
export function resolveExpressTrustProxySetting(
  trustProxyEnabled: boolean,
  trustedProxies: string[],
): false | string | string[] {
  if (!trustProxyEnabled) {
    return false;
  }
  if (trustedProxies.length === 0) {
    throw new UnsafeProductionConfigError(
      'TRUST_PROXY=true requires a non-empty TRUSTED_PROXIES allowlist before enabling Express trust proxy',
    );
  }
  return trustedProxies.length === 1 ? trustedProxies[0] : trustedProxies;
}

export function assertSafeCorsConfiguration(
  nodeEnv: string,
  corsOrigin: string,
): void {
  const origin = corsOrigin.trim();
  if (nodeEnv !== 'production') {
    return;
  }
  if (!origin || origin === '*') {
    throw new UnsafeProductionConfigError(
      'CORS_ORIGIN=* (or empty) is not allowed in production when credentialed cookies are enabled. Set an explicit origin allowlist, e.g. https://app.example.com',
    );
  }
  if (origin.includes('*')) {
    throw new UnsafeProductionConfigError(
      'Wildcard CORS_ORIGIN values are not allowed in production. Set an explicit origin.',
    );
  }
}

export function assertSafeGatewayLoopbackConfiguration(
  nodeEnv: string,
  gatewayAllowLoopback: string | undefined,
): void {
  if (nodeEnv !== 'production') {
    return;
  }
  if (gatewayAllowLoopback === 'true') {
    throw new UnsafeProductionConfigError(
      'GATEWAY_ALLOW_LOOPBACK=true cannot be enabled when NODE_ENV=production',
    );
  }
}

export function resolveCorsOriginOption(
  corsOrigin: string,
  nodeEnv?: string,
): string | string[] {
  const trimmed = corsOrigin.trim();
  const origins = trimmed.includes(',')
    ? trimmed
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
    : trimmed
      ? [trimmed]
      : [];
  const resolved =
    nodeEnv === 'development' || nodeEnv === 'test'
      ? withDevLoopbackAliases(origins)
      : origins;
  if (resolved.length === 1) return resolved[0];
  return resolved;
}

/**
 * In local/test only, treat http(s)://localhost and http(s)://127.0.0.1 on the
 * same port as the same browser origin. Production allowlists stay exact.
 */
function withDevLoopbackAliases(origins: string[]): string[] {
  const set = new Set(origins);
  for (const origin of origins) {
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    const alt =
      url.hostname === 'localhost'
        ? '127.0.0.1'
        : url.hostname === '127.0.0.1'
          ? 'localhost'
          : null;
    if (!alt) continue;
    const port = url.port ? `:${url.port}` : '';
    set.add(`${url.protocol}//${alt}${port}`);
  }
  return [...set];
}
