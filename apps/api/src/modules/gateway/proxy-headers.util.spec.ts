import {
  buildUpstreamRequestHeaders,
  filterUpstreamResponseHeaders,
} from './proxy-headers.util';

describe('proxy-headers.util', () => {
  it('strips hop-by-hop, RateGuard credentials, and inbound Authorization by default', () => {
    const headers = buildUpstreamRequestHeaders({
      host: 'gateway.local',
      connection: 'keep-alive',
      'x-api-key': 'rg_live_secret',
      cookie: 'rg_session=abc',
      'content-type': 'application/json',
      authorization: 'Bearer caller-token',
      'x-request-id': 'abc-123',
    });

    expect(headers.host).toBeUndefined();
    expect(headers.connection).toBeUndefined();
    expect(headers['x-api-key']).toBeUndefined();
    expect(headers.cookie).toBeUndefined();
    expect(headers.authorization).toBeUndefined();
    expect(headers['content-type']).toBe('application/json');
    expect(headers['x-request-id']).toBe('abc-123');
  });

  it('strips Authorization regardless of header casing', () => {
    const headers = buildUpstreamRequestHeaders({
      Authorization: 'Bearer Mixed-Case',
      'Content-Type': 'text/plain',
    });

    expect(headers.authorization).toBeUndefined();
    expect(headers['content-type']).toBe('text/plain');
  });

  it('strips duplicate Authorization array values from the caller', () => {
    // Node's IncomingHttpHeaders types `authorization` as string, but runtime
    // parsers may surface duplicate header values as string[].
    const headers = buildUpstreamRequestHeaders({
      authorization: ['Bearer one', 'Bearer two'],
      accept: 'application/json',
    } as unknown as import('http').IncomingHttpHeaders);

    expect(headers.authorization).toBeUndefined();
    expect(headers.accept).toBe('application/json');
  });

  it('applies explicitly configured upstream Authorization after stripping the caller', () => {
    const headers = buildUpstreamRequestHeaders(
      {
        authorization: 'Bearer caller-must-not-win',
        'x-request-id': 'rid',
      },
      { configuredAuthorization: 'Bearer upstream-configured' },
    );

    expect(headers.authorization).toBe('Bearer upstream-configured');
    expect(headers['x-request-id']).toBe('rid');
  });

  it('does not let empty configured Authorization reintroduce the caller value', () => {
    const headers = buildUpstreamRequestHeaders(
      { authorization: 'Bearer caller' },
      { configuredAuthorization: '   ' },
    );
    expect(headers.authorization).toBeUndefined();
  });

  it('strips untrusted forwarded headers and applies gateway-derived values', () => {
    const stripped = buildUpstreamRequestHeaders({
      forwarded: 'for=198.51.100.10',
      'x-forwarded-for': '198.51.100.10',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'evil.example',
      'x-real-ip': '198.51.100.10',
      'x-request-id': 'rid',
    });

    expect(stripped.forwarded).toBeUndefined();
    expect(stripped['x-forwarded-for']).toBeUndefined();
    expect(stripped['x-forwarded-proto']).toBeUndefined();
    expect(stripped['x-forwarded-host']).toBeUndefined();
    expect(stripped['x-real-ip']).toBeUndefined();
    expect(stripped['x-request-id']).toBe('rid');

    const trusted = buildUpstreamRequestHeaders(
      {
        'x-forwarded-for': '198.51.100.10',
        'x-real-ip': '198.51.100.10',
        'x-forwarded-proto': 'https',
        'x-forwarded-host': 'evil.example',
      },
      {
        clientIp: '203.0.113.9',
        forwardedProto: 'http',
        forwardedHost: 'gateway.local',
      },
    );

    expect(trusted['x-forwarded-for']).toBe('203.0.113.9');
    expect(trusted['x-real-ip']).toBe('203.0.113.9');
    expect(trusted['x-forwarded-proto']).toBe('http');
    expect(trusted['x-forwarded-host']).toBe('gateway.local');
  });

  it('filters hop-by-hop response headers', () => {
    const upstream = new Headers({
      'content-type': 'application/json',
      connection: 'close',
      'transfer-encoding': 'chunked',
      'x-upstream': '1',
    });
    const filtered = filterUpstreamResponseHeaders(upstream);
    expect(filtered['content-type']).toBe('application/json');
    expect(filtered['x-upstream']).toBe('1');
    expect(filtered.connection).toBeUndefined();
    expect(filtered['transfer-encoding']).toBeUndefined();
  });

  it('drops upstream rate-limit headers that would hide the gateway policy', () => {
    const upstream = new Headers({
      'content-type': 'application/json',
      'x-ratelimit-limit': '3600000',
      'x-ratelimit-remaining': '3599999',
      'x-ratelimit-reset': '1792826636',
      'ratelimit-limit': '100',
      'retry-after': '30',
      'x-request-id': 'abc',
    });
    const filtered = filterUpstreamResponseHeaders(upstream);
    expect(filtered['content-type']).toBe('application/json');
    expect(filtered['x-request-id']).toBe('abc');
    expect(filtered['x-ratelimit-limit']).toBeUndefined();
    expect(filtered['x-ratelimit-remaining']).toBeUndefined();
    expect(filtered['x-ratelimit-reset']).toBeUndefined();
    expect(filtered['ratelimit-limit']).toBeUndefined();
    expect(filtered['retry-after']).toBeUndefined();
  });
});
