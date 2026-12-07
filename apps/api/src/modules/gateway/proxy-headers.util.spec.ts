import {
  buildUpstreamRequestHeaders,
  filterUpstreamResponseHeaders,
} from './proxy-headers.util';

describe('proxy-headers.util', () => {
  it('strips hop-by-hop and RateGuard credential headers', () => {
    const headers = buildUpstreamRequestHeaders({
      host: 'gateway.local',
      connection: 'keep-alive',
      'x-api-key': 'rg_live_secret',
      cookie: 'rg_session=abc',
      'content-type': 'application/json',
      authorization: 'Bearer upstream-token',
      'x-request-id': 'abc-123',
    });

    expect(headers.host).toBeUndefined();
    expect(headers.connection).toBeUndefined();
    expect(headers['x-api-key']).toBeUndefined();
    expect(headers.cookie).toBeUndefined();
    expect(headers['content-type']).toBe('application/json');
    expect(headers.authorization).toBe('Bearer upstream-token');
    expect(headers['x-request-id']).toBe('abc-123');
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
});
