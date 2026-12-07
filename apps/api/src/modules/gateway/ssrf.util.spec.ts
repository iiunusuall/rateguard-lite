import { lookup as dnsLookup } from 'dns/promises';
import {
  assertSafeUpstreamUrlSyntax,
  isPrivateOrReservedIp,
  joinUpstreamUrl,
  normalizeIpHostname,
  resolveAndValidateUpstreamUrl,
  UnsafeUpstreamUrlError,
} from './ssrf.util';

jest.mock('dns/promises', () => ({
  lookup: jest.fn(),
}));

const mockedLookup = dnsLookup as jest.MockedFunction<typeof dnsLookup>;

describe('ssrf.util', () => {
  beforeEach(() => {
    mockedLookup.mockReset();
  });

  it('rejects non-http schemes and embedded credentials', () => {
    expect(() => assertSafeUpstreamUrlSyntax('ftp://example.com')).toThrow(
      UnsafeUpstreamUrlError,
    );
    expect(() =>
      assertSafeUpstreamUrlSyntax('https://user:pass@example.com'),
    ).toThrow(UnsafeUpstreamUrlError);
  });

  it('rejects localhost and private IP literals by default', () => {
    expect(() => assertSafeUpstreamUrlSyntax('http://localhost:3000')).toThrow(
      UnsafeUpstreamUrlError,
    );
    expect(() => assertSafeUpstreamUrlSyntax('http://127.0.0.1/x')).toThrow(
      UnsafeUpstreamUrlError,
    );
    expect(() => assertSafeUpstreamUrlSyntax('http://10.0.0.5')).toThrow(
      UnsafeUpstreamUrlError,
    );
    expect(() => assertSafeUpstreamUrlSyntax('http://169.254.169.254')).toThrow(
      UnsafeUpstreamUrlError,
    );
    expect(() => assertSafeUpstreamUrlSyntax('http://[::1]/')).toThrow(
      UnsafeUpstreamUrlError,
    );
  });

  it('allows loopback when explicitly enabled but still blocks private LAN IPs', () => {
    const url = assertSafeUpstreamUrlSyntax('http://127.0.0.1:9999/health', {
      allowLoopback: true,
    });
    expect(url.hostname).toBe('127.0.0.1');
    expect(() =>
      assertSafeUpstreamUrlSyntax('http://10.0.0.8', { allowLoopback: true }),
    ).toThrow(UnsafeUpstreamUrlError);
    expect(() =>
      assertSafeUpstreamUrlSyntax('http://192.168.1.10', {
        allowLoopback: true,
      }),
    ).toThrow(UnsafeUpstreamUrlError);
  });

  it('accepts public https URLs', () => {
    const url = assertSafeUpstreamUrlSyntax('https://api.example.com/v1');
    expect(url.protocol).toBe('https:');
  });

  it('detects private/reserved IPs and normalizes bracketed IPv6', () => {
    expect(isPrivateOrReservedIp('192.168.1.1')).toBe(true);
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);
    expect(normalizeIpHostname('[::1]')).toBe('::1');
    expect(isPrivateOrReservedIp('[::1]')).toBe(true);
  });

  it('joins base URL, path, and query safely', () => {
    expect(joinUpstreamUrl('https://api.example.com/base', 'users/1', 'x=1')).toBe(
      'https://api.example.com/base/users/1?x=1',
    );
  });

  it('rejects hostnames when any resolved address is private', async () => {
    mockedLookup.mockResolvedValue([
      { address: '8.8.8.8', family: 4 },
      { address: '10.0.0.1', family: 4 },
    ] as never);

    await expect(
      resolveAndValidateUpstreamUrl('https://evil.example'),
    ).rejects.toBeInstanceOf(UnsafeUpstreamUrlError);
  });

  it('returns validated addresses for pinning and ignores later DNS changes', async () => {
    mockedLookup.mockResolvedValueOnce([
      { address: '203.0.113.10', family: 4 },
    ] as never);

    const first = await resolveAndValidateUpstreamUrl('https://safe.example/hook');
    expect(first.addresses).toEqual([{ address: '203.0.113.10', family: 4 }]);

    // Simulate DNS rebinding on a subsequent resolve — callers must pin the
    // addresses from the validation that immediately precedes the connection.
    mockedLookup.mockResolvedValueOnce([
      { address: '169.254.169.254', family: 4 },
    ] as never);
    await expect(
      resolveAndValidateUpstreamUrl('https://safe.example/hook'),
    ).rejects.toBeInstanceOf(UnsafeUpstreamUrlError);
  });
});
