import express from 'express';
import request from 'supertest';
import {
  canonicalizeTrustedProxyEntries,
  resolveExpressTrustProxySetting,
} from './production-guards';

type IpResponse = { ip: string | null; remoteAddress: string | null };

/**
 * Exercises the real Express trust-proxy boundary used for req.ip
 * (auth rate limit + CLIENT_IP policy evaluation).
 */
function createIpApp(trust: false | string | string[]) {
  const app = express();
  if (trust !== false) {
    app.set('trust proxy', trust);
  }
  app.get('/ip', (req, res) => {
    const body: IpResponse = {
      ip: req.ip ?? null,
      remoteAddress: req.socket.remoteAddress ?? null,
    };
    res.json(body);
  });
  return app;
}

describe('Express TRUST_PROXY boundary (RG-2026-07)', () => {
  it('ignores forged X-Forwarded-For when trust proxy is disabled', async () => {
    const trust = resolveExpressTrustProxySetting(false, []);
    const app = createIpApp(trust);

    const res = await request(app)
      .get('/ip')
      .set('X-Forwarded-For', '198.51.100.10')
      .expect(200);

    const body = res.body as IpResponse;
    expect(body.ip).not.toBe('198.51.100.10');
    expect(String(body.ip)).toMatch(/127\.0\.0\.1|::ffff:127\.0\.0\.1|::1/);
  });

  it('uses forwarded client IP when the immediate peer is a trusted proxy', async () => {
    // supertest connects from loopback, so trust loopback as the edge proxy.
    const trust = resolveExpressTrustProxySetting(true, ['loopback']);
    const app = createIpApp(trust);

    const res = await request(app)
      .get('/ip')
      .set('X-Forwarded-For', '198.51.100.20')
      .expect(200);

    const body = res.body as IpResponse;
    expect(body.ip).toBe('198.51.100.20');
  });

  it('ignores forged X-Forwarded-For from an untrusted direct client', async () => {
    // Peer is loopback; allowlist only a private CIDR that does not include it.
    const trust = resolveExpressTrustProxySetting(true, ['10.0.0.0/8']);
    const app = createIpApp(trust);

    const res = await request(app)
      .get('/ip')
      .set('X-Forwarded-For', '203.0.113.50')
      .expect(200);

    const body = res.body as IpResponse;
    expect(body.ip).not.toBe('203.0.113.50');
    expect(String(body.ip)).toMatch(/127\.0\.0\.1|::ffff:127\.0\.0\.1|::1/);
  });

  it('selects the client IP from a multi-hop forwarded chain behind a trusted proxy', async () => {
    const trust = resolveExpressTrustProxySetting(true, [
      '127.0.0.1',
      '::1',
      'loopback',
    ]);
    const app = createIpApp(trust);

    const res = await request(app)
      .get('/ip')
      .set('X-Forwarded-For', '203.0.113.9, 192.0.2.1')
      .expect(200);

    const body = res.body as IpResponse;
    // Express walks from the trusted peer leftward and stops at the first
    // untrusted hop — here 192.0.2.1 is the client seen by the edge proxy.
    expect(body.ip).toBe('192.0.2.1');
  });

  it('uses the original client when intermediate hops are also trusted', async () => {
    const trust = resolveExpressTrustProxySetting(true, [
      'loopback',
      '192.0.2.1',
    ]);
    const app = createIpApp(trust);

    const res = await request(app)
      .get('/ip')
      .set('X-Forwarded-For', '203.0.113.9, 192.0.2.1')
      .expect(200);

    const body = res.body as IpResponse;
    expect(body.ip).toBe('203.0.113.9');
  });

  it('does not treat a malformed X-Forwarded-For as a usable client IP when untrusted', async () => {
    const trust = resolveExpressTrustProxySetting(false, []);
    const app = createIpApp(trust);

    const res = await request(app)
      .get('/ip')
      .set('X-Forwarded-For', 'not-an-ip, also-bad')
      .expect(200);

    const body = res.body as IpResponse;
    expect(String(body.ip)).toMatch(/127\.0\.0\.1|::ffff:127\.0\.0\.1|::1/);
  });

  it('does not trust arbitrary IPv4 peers when mapped full-space is canonicalized away', async () => {
    // Raw ::ffff:0:0/96 would make proxy-addr trust every IPv4 peer; validation
    // rejects it. A safe mapped private range canonicalizes to 10.0.0.0/8.
    expect(() => canonicalizeTrustedProxyEntries(['::ffff:0:0/96'])).toThrow(
      /too broad/,
    );
    expect(() =>
      canonicalizeTrustedProxyEntries(['0:0:0:0:0:ffff:0:0/96']),
    ).toThrow(/too broad/);

    const canonical = canonicalizeTrustedProxyEntries(['::ffff:a00:0/104']);
    expect(canonical).toEqual(['10.0.0.0/8']);
    const trust = resolveExpressTrustProxySetting(true, canonical);
    const app = createIpApp(trust);

    const res = await request(app)
      .get('/ip')
      .set('X-Forwarded-For', '203.0.113.50')
      .expect(200);

    const body = res.body as IpResponse;
    // Loopback peer is outside 10.0.0.0/8 — forged XFF must be ignored.
    expect(body.ip).not.toBe('203.0.113.50');
    expect(String(body.ip)).toMatch(/127\.0\.0\.1|::ffff:127\.0\.0\.1|::1/);
  });

  it('trusts loopback consistently for mapped and literal IPv4 host allowlists', async () => {
    const fromMapped = canonicalizeTrustedProxyEntries(['::ffff:7f00:1']);
    const fromDotted = canonicalizeTrustedProxyEntries(['::ffff:127.0.0.1']);
    const fromLiteral = canonicalizeTrustedProxyEntries(['127.0.0.1']);
    expect(fromMapped).toEqual(['127.0.0.1']);
    expect(fromDotted).toEqual(['127.0.0.1']);
    expect(fromLiteral).toEqual(['127.0.0.1']);

    for (const allowlist of [fromMapped, fromDotted, fromLiteral]) {
      const trust = resolveExpressTrustProxySetting(true, allowlist);
      const app = createIpApp(trust);
      const res = await request(app)
        .get('/ip')
        .set('X-Forwarded-For', '198.51.100.77')
        .expect(200);
      expect((res.body as IpResponse).ip).toBe('198.51.100.77');
    }
  });
});
