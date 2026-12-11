import * as http from 'http';
import * as https from 'https';
import type { LookupFunction } from 'net';
import { isIP } from 'net';
import type { Readable } from 'stream';
import type { ResolvedAddress } from './ssrf.util';

export const DEFAULT_MAX_RESPONSE_BYTES = 1024 * 1024;
/** Webhook receivers: drain at most this many response bytes. */
export const WEBHOOK_MAX_RESPONSE_BYTES = 64 * 1024;

export class ResponseTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`Response body exceeded ${maxBytes} bytes`);
    this.name = 'ResponseTooLargeError';
  }
}

export type PinnedHttpRequestInit = {
  method: string;
  headers?: Record<string, string>;
  body?: Buffer | string | Uint8Array;
  signal?: AbortSignal;
  /** Validated addresses from SSRF resolution — connection uses only these. */
  addresses: ResolvedAddress[];
  /** Maximum response body bytes to buffer. */
  maxResponseBytes: number;
  /**
   * When true, exceeding maxResponseBytes destroys the socket and throws.
   * When false (webhooks), stop reading, destroy, and return truncated=true
   * without throwing (status code still usable).
   */
  throwOnOversized?: boolean;
  /**
   * Optional extra CA material for TLS verification (tests / private PKI).
   * Never disables verification — rejectUnauthorized stays true.
   */
  ca?: string | Buffer | Array<string | Buffer>;
};

export type PinnedHttpResponse = {
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
  truncated: boolean;
};

/**
 * Build a Node.js `lookup` that never re-queries DNS: it returns only the
 * pre-validated addresses. Node 20+ net.connect often calls lookup with
 * `options.all === true`.
 */
export function createPinnedLookup(
  addresses: ResolvedAddress[],
): LookupFunction {
  if (addresses.length === 0) {
    throw new Error('pinned lookup requires at least one address');
  }

  const pinned = addresses.map((entry) => ({
    address: entry.address,
    family: entry.family,
  }));

  const lookup: LookupFunction = ((
    _hostname: string,
    options: unknown,
    callback?: unknown,
  ) => {
    let opts: { all?: boolean } | number | undefined;
    let cb: (
      err: NodeJS.ErrnoException | null,
      address: string | Array<{ address: string; family: number }>,
      family?: number,
    ) => void;

    if (typeof options === 'function') {
      cb = options as typeof cb;
      opts = undefined;
    } else {
      opts = options as { all?: boolean } | number | undefined;
      cb = callback as typeof cb;
    }

    const all =
      typeof opts === 'object' && opts !== null && opts.all === true;

    if (all) {
      cb(null, pinned.slice());
      return;
    }

    const first = pinned[0];
    cb(null, first.address, first.family);
  }) as LookupFunction;

  return lookup;
}

export async function readBodyLimited(
  stream: Readable,
  maxBytes: number,
  options: { throwOnOversized?: boolean } = {},
): Promise<{ buffer: Buffer; truncated: boolean }> {
  const chunks: Buffer[] = [];
  let total = 0;
  let truncated = false;

  try {
    for await (const chunk of stream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (total + buf.length > maxBytes) {
        const remain = Math.max(0, maxBytes - total);
        if (remain > 0) {
          chunks.push(buf.subarray(0, remain));
        }
        total = maxBytes;
        truncated = true;
        stream.destroy();
        if (options.throwOnOversized) {
          throw new ResponseTooLargeError(maxBytes);
        }
        break;
      }
      chunks.push(buf);
      total += buf.length;
    }
  } catch (error) {
    if (error instanceof ResponseTooLargeError) {
      throw error;
    }
    if (truncated && !options.throwOnOversized) {
      return { buffer: Buffer.concat(chunks), truncated: true };
    }
    throw error;
  }

  return { buffer: Buffer.concat(chunks), truncated };
}

/**
 * Perform an HTTP(S) request with DNS pinned to previously validated IPs.
 * TLS SNI / certificate verification use the original hostname.
 * The Host header defaults to the URL host when not provided.
 * Redirects are not followed (single request only).
 */
export function pinnedHttpRequest(
  targetUrl: URL,
  init: PinnedHttpRequestInit,
): Promise<PinnedHttpResponse> {
  const lib = targetUrl.protocol === 'https:' ? https : http;
  const port =
    targetUrl.port ||
    (targetUrl.protocol === 'https:' ? '443' : '80');
  const lookup = createPinnedLookup(init.addresses);
  const headers: Record<string, string> = { ...(init.headers ?? {}) };
  if (!hasHeader(headers, 'host')) {
    headers.Host = targetUrl.host;
  }

  const throwOnOversized = init.throwOnOversized !== false;

  return new Promise<PinnedHttpResponse>((resolve, reject) => {
    let settled = false;
    const finish = (error: Error | null, value?: PinnedHttpResponse) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(value as PinnedHttpResponse);
    };

    const hostname = targetUrl.hostname;
    // Node 20+ forbids TLS servername set to an IP literal (ERR_INVALID_ARG_VALUE).
    const servername = isIP(hostname) ? undefined : hostname;
    const req = lib.request(
      {
        protocol: targetUrl.protocol,
        hostname,
        ...(servername ? { servername } : {}),
        port,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method: init.method,
        headers,
        lookup,
        // Keep default TLS verification (rejectUnauthorized: true).
        ...(targetUrl.protocol === 'https:' && init.ca
          ? { ca: init.ca, rejectUnauthorized: true }
          : {}),
      },
      (res) => {
        void readBodyLimited(res, init.maxResponseBytes, { throwOnOversized })
          .then(({ buffer, truncated }) => {
            finish(null, {
              statusCode: res.statusCode ?? 0,
              headers: res.headers,
              body: buffer,
              truncated,
            });
          })
          .catch((error: unknown) => {
            finish(
              error instanceof Error ? error : new Error(String(error)),
            );
          });
      },
    );

    const onAbort = () => {
      req.destroy();
      const abortError = new Error('The operation was aborted');
      abortError.name = 'AbortError';
      finish(abortError);
    };

    if (init.signal) {
      if (init.signal.aborted) {
        onAbort();
        return;
      }
      init.signal.addEventListener('abort', onAbort, { once: true });
    }

    req.on('error', (error) => {
      finish(error);
    });

    req.on('timeout', () => {
      req.destroy();
      const timeoutError = new Error('Request timed out');
      timeoutError.name = 'TimeoutError';
      finish(timeoutError);
    });

    if (init.body != null) {
      req.write(init.body);
    }
    req.end();
  });
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  const lower = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === lower);
}

export function familyOfIp(address: string): 4 | 6 {
  const version = isIP(address);
  if (version === 4) return 4;
  if (version === 6) return 6;
  throw new Error(`Invalid IP address for family detection: ${address}`);
}
