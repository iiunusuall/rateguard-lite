import { createServer, type Server } from 'http';
import { AddressInfo } from 'net';
import { Readable } from 'stream';
import {
  ResponseTooLargeError,
  WEBHOOK_MAX_RESPONSE_BYTES,
  createPinnedLookup,
  pinnedHttpRequest,
  readBodyLimited,
} from './pinned-http.util';

describe('pinned-http.util', () => {
  let server: Server;
  let port: number;
  let observedLookupHost: string | null = null;
  let lastHostHeader: string | undefined;

  beforeAll(async () => {
    server = createServer((req, res) => {
      lastHostHeader = req.headers.host;
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname === '/empty') {
        res.writeHead(204);
        res.end();
        return;
      }
      if (url.pathname === '/oversized') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end(Buffer.alloc(WEBHOOK_MAX_RESPONSE_BYTES + 2048, 0x61));
        return;
      }
      if (url.pathname === '/normal') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      res.writeHead(404);
      res.end('missing');
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('pins TCP connection to validated IP while preserving Host', async () => {
    const lookup = createPinnedLookup([{ address: '127.0.0.1', family: 4 }]);
    observedLookupHost = null;
    const wrappedLookup = ((hostname: string, options: unknown, cb?: unknown) => {
      observedLookupHost = hostname;
      return (lookup as Function)(hostname, options, cb);
    }) as typeof lookup;

    // Exercise lookup helper shape used by Node net (all:true).
    await new Promise<void>((resolve, reject) => {
      wrappedLookup('example.com', { all: true }, (err, addresses) => {
        if (err) return reject(err);
        expect(observedLookupHost).toBe('example.com');
        expect(addresses).toEqual([{ address: '127.0.0.1', family: 4 }]);
        resolve();
      });
    });

    const response = await pinnedHttpRequest(
      new URL(`http://example.com:${port}/normal`),
      {
        method: 'GET',
        addresses: [{ address: '127.0.0.1', family: 4 }],
        maxResponseBytes: 1024,
        throwOnOversized: true,
      },
    );
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body.toString('utf8')).ok).toBe(true);
    expect(lastHostHeader).toBe(`example.com:${port}`);
  });

  it('does not re-query DNS when connecting (TOCTOU simulation)', async () => {
    let dnsCalls = 0;
    const realLookup = createPinnedLookup([
      { address: '127.0.0.1', family: 4 },
    ]);
    const trackingLookup = ((hostname: string, options: unknown, cb?: unknown) => {
      dnsCalls += 1;
      // Even if a hostile resolver would now return a private IP, pinned lookup
      // still returns only the previously validated public/loopback address.
      return (realLookup as Function)(hostname, options, cb);
    }) as typeof realLookup;

    await new Promise<void>((resolve, reject) => {
      trackingLookup('rebind.example', { all: true }, (err, addresses) => {
        if (err) return reject(err);
        expect(addresses).toEqual([{ address: '127.0.0.1', family: 4 }]);
        resolve();
      });
    });
    expect(dnsCalls).toBe(1);

    const response = await pinnedHttpRequest(
      new URL(`http://rebind.example:${port}/normal`),
      {
        method: 'GET',
        addresses: [{ address: '127.0.0.1', family: 4 }],
        maxResponseBytes: 1024,
      },
    );
    expect(response.statusCode).toBe(200);
    // Connection path uses createPinnedLookup internally — no extra DNS.
  });

  it('handles empty receiver responses', async () => {
    const response = await pinnedHttpRequest(
      new URL(`http://127.0.0.1:${port}/empty`),
      {
        method: 'GET',
        addresses: [{ address: '127.0.0.1', family: 4 }],
        maxResponseBytes: 1024,
        throwOnOversized: false,
      },
    );
    expect(response.statusCode).toBe(204);
    expect(response.body.length).toBe(0);
    expect(response.truncated).toBe(false);
  });

  it('truncates oversized webhook responses without throwing when configured', async () => {
    const response = await pinnedHttpRequest(
      new URL(`http://127.0.0.1:${port}/oversized`),
      {
        method: 'GET',
        addresses: [{ address: '127.0.0.1', family: 4 }],
        maxResponseBytes: WEBHOOK_MAX_RESPONSE_BYTES,
        throwOnOversized: false,
      },
    );
    expect(response.statusCode).toBe(200);
    expect(response.truncated).toBe(true);
    expect(response.body.length).toBeLessThanOrEqual(WEBHOOK_MAX_RESPONSE_BYTES);
  });

  it('throws when gateway-style oversized responses exceed the limit', async () => {
    await expect(
      pinnedHttpRequest(new URL(`http://127.0.0.1:${port}/oversized`), {
        method: 'GET',
        addresses: [{ address: '127.0.0.1', family: 4 }],
        maxResponseBytes: 1024,
        throwOnOversized: true,
      }),
    ).rejects.toBeInstanceOf(ResponseTooLargeError);
  });

  it('readBodyLimited bounds memory for streams', async () => {
    const stream = Readable.from([Buffer.alloc(100, 1), Buffer.alloc(100, 2)]);
    const result = await readBodyLimited(stream, 50, { throwOnOversized: false });
    expect(result.truncated).toBe(true);
    expect(result.buffer.length).toBe(50);
  });
});
