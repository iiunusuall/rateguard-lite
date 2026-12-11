import {
  assertSafeTrustProxyConfiguration,
  parseTrustedProxies,
} from './production-guards';

/**
 * Mirrors apps/api/src/config/configuration.ts TRUST_PROXY handling without
 * reloading the Nest config factory (avoids ESM extension / env race issues).
 */
describe('configuration trustedProxies canonicalization', () => {
  it('canonicalizes mapped proxies when TRUST_PROXY would be enabled', () => {
    const raw = parseTrustedProxies('::ffff:a00:0/104,loopback');
    const trustedProxies = assertSafeTrustProxyConfiguration(
      'development',
      'true',
      raw.join(','),
    );
    expect(trustedProxies).toEqual(['10.0.0.0/8', 'loopback']);
  });

  it('keeps parsed proxies as-is when TRUST_PROXY would stay disabled', () => {
    const trustedProxies = parseTrustedProxies('10.0.0.0/8');
    expect(trustedProxies).toEqual(['10.0.0.0/8']);
  });
});
