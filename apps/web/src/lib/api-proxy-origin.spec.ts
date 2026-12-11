import { describe, expect, it } from 'vitest';
import {
  buildV1ApiRewrites,
  normalizeApiProxyOrigin,
  resolveApiProxyOriginForNextConfig,
} from './api-proxy-origin';

describe('normalizeApiProxyOrigin', () => {
  it('accepts a valid https origin and strips a trailing slash', () => {
    expect(
      normalizeApiProxyOrigin('https://rateguard-api.onrender.com/'),
    ).toBe('https://rateguard-api.onrender.com');
  });

  it('rejects http origins including localhost with a clear error', () => {
    expect(() => normalizeApiProxyOrigin('http://localhost:3000')).toThrow(
      /must use https: \(http: is not allowed, including localhost\)/,
    );
    expect(() =>
      normalizeApiProxyOrigin('http://rateguard-api.onrender.com'),
    ).toThrow(/must use https:/);
  });

  it('rejects paths, queries, credentials, and wildcards', () => {
    expect(() =>
      normalizeApiProxyOrigin('https://api.example.com/v1'),
    ).toThrow(/origin only/);
    expect(() =>
      normalizeApiProxyOrigin('https://user:pass@api.example.com'),
    ).toThrow(/credentials/);
    expect(() => normalizeApiProxyOrigin('https://*.onrender.com')).toThrow(
      /wildcard/i,
    );
  });

  it('returns null for missing or blank values', () => {
    expect(normalizeApiProxyOrigin(undefined)).toBeNull();
    expect(normalizeApiProxyOrigin('  ')).toBeNull();
  });
});

describe('resolveApiProxyOriginForNextConfig', () => {
  it('fails clearly when Vercel deploy lacks RATEGUARD_API_PROXY_ORIGIN', () => {
    expect(() =>
      resolveApiProxyOriginForNextConfig({
        vercel: '1',
        rateguardApiProxyOrigin: undefined,
      }),
    ).toThrow(/RATEGUARD_API_PROXY_ORIGIN is required on Vercel/);
  });

  it('allows local builds without a proxy origin', () => {
    expect(
      resolveApiProxyOriginForNextConfig({
        vercel: undefined,
        rateguardApiProxyOrigin: undefined,
      }),
    ).toBeNull();
  });
});

describe('buildV1ApiRewrites', () => {
  it('preserves /v1 path prefix against a fixed origin', () => {
    expect(
      buildV1ApiRewrites('https://rateguard-api.onrender.com'),
    ).toEqual([
      {
        source: '/v1/:path*',
        destination: 'https://rateguard-api.onrender.com/v1/:path*',
      },
    ]);
  });

  it('returns no rewrites when origin is unset (not an open proxy)', () => {
    expect(buildV1ApiRewrites(null)).toEqual([]);
  });
});
