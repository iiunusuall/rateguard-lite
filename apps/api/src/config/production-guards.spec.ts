import {
  UnsafeProductionConfigError,
  assertSafeCorsConfiguration,
  assertSafeGatewayLoopbackConfiguration,
  assertSafeTrustProxyConfiguration,
  canonicalizeTrustedProxyEntries,
  parseTrustedProxies,
  resolveCorsOriginOption,
  resolveExpressTrustProxySetting,
} from './production-guards';
import { validateEnv } from './env.validation';

const baseEnv = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
  JWT_SECRET: 'x'.repeat(32),
};

describe('production-guards', () => {
  it('rejects CORS_ORIGIN=* in production', () => {
    expect(() => assertSafeCorsConfiguration('production', '*')).toThrow(
      UnsafeProductionConfigError,
    );
  });

  it('allows explicit origins in production', () => {
    expect(() =>
      assertSafeCorsConfiguration('production', 'https://app.example.com'),
    ).not.toThrow();
  });

  it('allows * in development', () => {
    expect(() => assertSafeCorsConfiguration('development', '*')).not.toThrow();
  });

  it('rejects GATEWAY_ALLOW_LOOPBACK in production', () => {
    expect(() =>
      assertSafeGatewayLoopbackConfiguration('production', 'true'),
    ).toThrow(UnsafeProductionConfigError);
  });

  it('allows loopback flag outside production', () => {
    expect(() =>
      assertSafeGatewayLoopbackConfiguration('test', 'true'),
    ).not.toThrow();
  });

  it('resolves comma-separated CORS allowlists', () => {
    expect(
      resolveCorsOriginOption('http://localhost:3001,https://app.example.com'),
    ).toEqual(['http://localhost:3001', 'https://app.example.com']);
  });

  it('accepts localhost and 127.0.0.1 for the same port outside production', () => {
    expect(
      resolveCorsOriginOption('http://localhost:3001', 'development'),
    ).toEqual(['http://localhost:3001', 'http://127.0.0.1:3001']);
  });

  it('does not add loopback aliases in production', () => {
    expect(
      resolveCorsOriginOption('http://localhost:3001', 'production'),
    ).toBe('http://localhost:3001');
  });

  it('validateEnv fails startup for unsafe production CORS', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        CORS_ORIGIN: '*',
      }),
    ).toThrow(/CORS_ORIGIN/);
  });

  it('validateEnv fails startup for production loopback', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://app.example.com',
        GATEWAY_ALLOW_LOOPBACK: 'true',
      }),
    ).toThrow(/GATEWAY_ALLOW_LOOPBACK/);
  });

  it('validateEnv accepts safe production config', () => {
    const env = validateEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://app.example.com',
    });
    expect(env.CORS_ORIGIN).toBe('https://app.example.com');
  });

  it('validateEnv rejects RATE_LIMIT_FAIL_OPEN in production', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://app.example.com',
        RATE_LIMIT_FAIL_OPEN: 'true',
      }),
    ).toThrow(/RATE_LIMIT_FAIL_OPEN/);
  });

  it('validateEnv rejects a malformed ENCRYPTION_KEY at startup', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        ENCRYPTION_KEY: 'not-a-key',
      }),
    ).toThrow(/ENCRYPTION_KEY/);
  });

  it('validateEnv accepts a 32-byte ENCRYPTION_KEY and an unset key', () => {
    expect(
      validateEnv({
        ...baseEnv,
        ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      }).ENCRYPTION_KEY,
    ).toBe('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
    expect(validateEnv(baseEnv).ENCRYPTION_KEY).toBeUndefined();
  });

  it('validateEnv allows RATE_LIMIT_FAIL_OPEN outside production', () => {
    const env = validateEnv({
      ...baseEnv,
      NODE_ENV: 'development',
      RATE_LIMIT_FAIL_OPEN: 'true',
    });
    expect(env.RATE_LIMIT_FAIL_OPEN).toBe('true');
  });

  it('parses TRUSTED_PROXIES allowlists', () => {
    expect(parseTrustedProxies(undefined)).toEqual([]);
    expect(parseTrustedProxies('')).toEqual([]);
    expect(parseTrustedProxies(' 10.0.0.1, 10.0.0.0/8 ,loopback ')).toEqual([
      '10.0.0.1',
      '10.0.0.0/8',
      'loopback',
    ]);
  });

  it('assert return value is the canonical list Nest config should store', () => {
    expect(
      assertSafeTrustProxyConfiguration(
        'production',
        'true',
        '::ffff:a00:0/104,loopback',
      ),
    ).toEqual(['10.0.0.0/8', 'loopback']);
  });

  it('rejects TRUST_PROXY=true without TRUSTED_PROXIES', () => {
    expect(() =>
      assertSafeTrustProxyConfiguration('production', 'true', undefined),
    ).toThrow(/TRUSTED_PROXIES/);
    expect(() =>
      assertSafeTrustProxyConfiguration('development', 'true', ''),
    ).toThrow(/TRUSTED_PROXIES/);
  });

  it('rejects exact /0 and wildcard trust-all entries', () => {
    expect(() =>
      assertSafeTrustProxyConfiguration('production', 'true', '0.0.0.0/0'),
    ).toThrow(/too broad/);
    expect(() =>
      assertSafeTrustProxyConfiguration('production', 'true', '::/0'),
    ).toThrow(/too broad/);
    expect(() =>
      assertSafeTrustProxyConfiguration('production', 'true', '*'),
    ).toThrow(/trusts all clients/);
  });

  it('rejects over-broad IPv4 /1 prefixes', () => {
    expect(() =>
      assertSafeTrustProxyConfiguration('production', 'true', '0.0.0.0/1'),
    ).toThrow(/too broad/);
    expect(() =>
      assertSafeTrustProxyConfiguration('production', 'true', '128.0.0.0/1'),
    ).toThrow(/too broad/);
  });

  it('rejects IPv4 covering pairs and overlapping full-space unions', () => {
    expect(() =>
      assertSafeTrustProxyConfiguration(
        'production',
        'true',
        '0.0.0.0/1,128.0.0.0/1',
      ),
    ).toThrow(/too broad/);

    // /8 floors pass individually; 256 adjacent /8s still cover all IPv4.
    const allSlash8 = Array.from(
      { length: 256 },
      (_, i) => `${i}.0.0.0/8`,
    ).join(',');
    expect(() =>
      assertSafeTrustProxyConfiguration('production', 'true', allSlash8),
    ).toThrow(/entire IPv4/);

    expect(() =>
      assertSafeTrustProxyConfiguration(
        'production',
        'true',
        '0.0.0.0/8,0.0.0.0/8,1.0.0.0/8',
      ),
    ).not.toThrow();
  });

  it('rejects over-broad IPv6 /1 prefixes and covering pairs', () => {
    expect(() =>
      assertSafeTrustProxyConfiguration('production', 'true', '::/1'),
    ).toThrow(/too broad/);
    expect(() =>
      assertSafeTrustProxyConfiguration('production', 'true', '8000::/1'),
    ).toThrow(/too broad/);
    expect(() =>
      assertSafeTrustProxyConfiguration('production', 'true', '::/1,8000::/1'),
    ).toThrow(/too broad/);
  });

  it('rejects equivalent split ranges that cover an address family', () => {
    expect(() =>
      assertSafeTrustProxyConfiguration(
        'production',
        'true',
        '0.0.0.0/2,64.0.0.0/2,128.0.0.0/2,192.0.0.0/2',
      ),
    ).toThrow(/too broad/);
  });

  it('accepts legitimate private ranges and specific proxy IPs', () => {
    expect(() =>
      assertSafeTrustProxyConfiguration('production', 'true', '10.0.0.0/8'),
    ).not.toThrow();
    expect(() =>
      assertSafeTrustProxyConfiguration(
        'production',
        'true',
        '10.0.0.5,172.16.0.0/12,192.168.1.1',
      ),
    ).not.toThrow();
  });

  it('preserves named loopback, linklocal, and uniquelocal entries', () => {
    expect(() =>
      assertSafeTrustProxyConfiguration('development', 'true', 'loopback'),
    ).not.toThrow();
    expect(() =>
      assertSafeTrustProxyConfiguration('development', 'true', 'linklocal'),
    ).not.toThrow();
    expect(() =>
      assertSafeTrustProxyConfiguration('development', 'true', 'uniquelocal'),
    ).not.toThrow();
    expect(() =>
      assertSafeTrustProxyConfiguration(
        'production',
        'true',
        '10.0.0.0/8,loopback',
      ),
    ).not.toThrow();
  });

  it('rejects malformed TRUSTED_PROXIES entries', () => {
    expect(() =>
      assertSafeTrustProxyConfiguration('production', 'true', 'not a proxy'),
    ).toThrow(/not a valid IP/);
  });

  it('allows TRUST_PROXY with an explicit allowlist', () => {
    expect(() =>
      assertSafeTrustProxyConfiguration(
        'production',
        'true',
        '10.0.0.0/8,loopback',
      ),
    ).not.toThrow();
    expect(
      resolveExpressTrustProxySetting(true, ['10.0.0.0/8', 'loopback']),
    ).toEqual(['10.0.0.0/8', 'loopback']);
    expect(resolveExpressTrustProxySetting(false, [])).toBe(false);
  });

  it('validateEnv rejects production TRUST_PROXY without TRUSTED_PROXIES', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://app.example.com',
        TRUST_PROXY: 'true',
      }),
    ).toThrow(/TRUSTED_PROXIES/);
  });

  it('validateEnv rejects over-broad TRUSTED_PROXIES at startup', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://app.example.com',
        TRUST_PROXY: 'true',
        TRUSTED_PROXIES: '0.0.0.0/1,128.0.0.0/1',
      }),
    ).toThrow(/too broad/);
  });

  it('validateEnv accepts production TRUST_PROXY with TRUSTED_PROXIES', () => {
    const env = validateEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://app.example.com',
      TRUST_PROXY: 'true',
      TRUSTED_PROXIES: '10.0.0.0/8',
    });
    expect(env.TRUST_PROXY).toBe('true');
    expect(env.TRUSTED_PROXIES).toBe('10.0.0.0/8');
  });

  it('allows TRUST_PROXY disabled regardless of environment', () => {
    expect(() =>
      assertSafeTrustProxyConfiguration('production', 'false', undefined),
    ).not.toThrow();
    expect(() =>
      assertSafeTrustProxyConfiguration('production', undefined, undefined),
    ).not.toThrow();
  });

  describe('IPv4-mapped IPv6 canonicalization (H1)', () => {
    const mappedFullSpaceForms = [
      '::ffff:0.0.0.0/96',
      '::ffff:0:0/96',
      '0:0:0:0:0:ffff:0:0/96',
      '0:0:0:0:0:ffff:0.0.0.0/96',
      '::FFFF:0:0/96',
    ];

    const mappedSlash103Forms = [
      '::ffff:0.0.0.0/103',
      '::ffff:0:0/103',
      '0:0:0:0:0:ffff:0:0/103',
    ];

    const mappedPrivate10Forms = [
      '::ffff:10.0.0.0/104',
      '::ffff:a00:0/104',
      '0:0:0:0:0:ffff:a00:0/104',
      '0:0:0:0:0:ffff:10.0.0.0/104',
    ];

    const mappedHostForms = [
      '::ffff:10.1.2.3',
      '::ffff:10.1.2.3/128',
      '::ffff:a01:203',
      '::ffff:a01:203/128',
      '0:0:0:0:0:ffff:10.1.2.3',
      '0:0:0:0:0:ffff:a01:203/128',
    ];

    it.each(mappedFullSpaceForms)(
      'rejects mapped full-space form %s as IPv4 /0',
      (entry) => {
        expect(() => canonicalizeTrustedProxyEntries([entry])).toThrow(
          /too broad/,
        );
        expect(() =>
          assertSafeTrustProxyConfiguration('production', 'true', entry),
        ).toThrow(/too broad/);
      },
    );

    it.each(mappedSlash103Forms)(
      'rejects mapped /103 form %s as IPv4 /7',
      (entry) => {
        expect(() => canonicalizeTrustedProxyEntries([entry])).toThrow(
          /too broad/,
        );
      },
    );

    it.each(mappedPrivate10Forms)(
      'canonicalizes mapped private form %s to 10.0.0.0/8',
      (entry) => {
        expect(canonicalizeTrustedProxyEntries([entry])).toEqual([
          '10.0.0.0/8',
        ]);
        expect(() =>
          assertSafeTrustProxyConfiguration('production', 'true', entry),
        ).not.toThrow();
      },
    );

    it.each(mappedHostForms)(
      'canonicalizes mapped host form %s to 10.1.2.3',
      (entry) => {
        expect(canonicalizeTrustedProxyEntries([entry])).toEqual(['10.1.2.3']);
      },
    );

    it('produces identical outcomes for equivalent dotted/hex/expanded inputs', () => {
      const acceptForms = mappedPrivate10Forms;
      const rejectForms = mappedFullSpaceForms;
      for (const entry of acceptForms) {
        expect(canonicalizeTrustedProxyEntries([entry])).toEqual([
          '10.0.0.0/8',
        ]);
      }
      for (const entry of rejectForms) {
        expect(() => canonicalizeTrustedProxyEntries([entry])).toThrow(
          UnsafeProductionConfigError,
        );
      }
    });

    it('rejects broad IPv6 CIDRs that intersect the mapped window', () => {
      // ::/80 contains ::ffff:0:0/96. ::/90 does not (bit 80 differs).
      expect(() => canonicalizeTrustedProxyEntries(['::/80'])).toThrow(
        /overlaps the IPv4-mapped/,
      );
      expect(() => canonicalizeTrustedProxyEntries(['::/64'])).toThrow(
        /overlaps the IPv4-mapped/,
      );
      expect(() =>
        assertSafeTrustProxyConfiguration('production', 'true', '::/80'),
      ).toThrow(/overlaps the IPv4-mapped/);
      expect(canonicalizeTrustedProxyEntries(['2001:db8::/32'])).toEqual([
        '2001:db8::/32',
      ]);
    });

    it('rejects mixed IPv4 + mapped entries that cover all IPv4', () => {
      // 0–127 via normal /8s; 128–255 via mapped /104 equivalents.
      const lower = Array.from({ length: 128 }, (_, i) => `${i}.0.0.0/8`);
      const upper = Array.from({ length: 128 }, (_, i) => {
        const octet = 128 + i;
        const hi = (octet << 8).toString(16);
        return `::ffff:${hi}:0/104`;
      });
      expect(() =>
        canonicalizeTrustedProxyEntries([...lower, ...upper]),
      ).toThrow(/entire IPv4/);
    });

    it('returns the same canonical list assert hands to Express', () => {
      const raw = '::ffff:a00:0/104,loopback,::ffff:7f00:1';
      const fromAssert = assertSafeTrustProxyConfiguration(
        'production',
        'true',
        raw,
      );
      expect(fromAssert).toEqual(['10.0.0.0/8', 'loopback', '127.0.0.1']);
      expect(resolveExpressTrustProxySetting(true, fromAssert)).toEqual([
        '10.0.0.0/8',
        'loopback',
        '127.0.0.1',
      ]);
    });

    it('preserves ordinary IPv4/IPv6 and named ranges after remapping peers', () => {
      expect(
        canonicalizeTrustedProxyEntries([
          '10.0.0.0/8',
          '2001:db8::/32',
          'loopback',
          'linklocal',
          'uniquelocal',
          '192.168.1.1',
        ]),
      ).toEqual([
        '10.0.0.0/8',
        '2001:db8::/32',
        'loopback',
        'linklocal',
        'uniquelocal',
        '192.168.1.1',
      ]);
    });
  });
});
