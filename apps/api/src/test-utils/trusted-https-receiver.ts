import { spawnSync } from 'child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'fs';
import { createServer, type Server } from 'https';
import { tmpdir } from 'os';
import { join } from 'path';
import type { IncomingMessage, ServerResponse } from 'http';
import type { AddressInfo } from 'net';

export type TrustedHttpsReceiver = {
  url: string;
  caPem: string;
  close: () => Promise<void>;
  /** Requests received (method + path only; bodies are not retained). */
  hits: Array<{ method?: string; url?: string; status: number }>;
};

function resolveOpenssl(): string {
  const candidates = [
    process.env.OPENSSL_PATH,
    'C:\\Program Files\\Git\\usr\\bin\\openssl.exe',
    'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe',
    'openssl',
  ].filter((value): value is string => Boolean(value));
  for (const candidate of candidates) {
    if (candidate === 'openssl' || existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error('openssl is required for trusted HTTPS webhook tests');
}

function runOpenssl(openssl: string, args: string[], cwd: string) {
  const result = spawnSync(openssl, args, {
    cwd,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(
      `openssl ${args.join(' ')} failed: ${result.stderr || result.stdout}`,
    );
  }
}

/**
 * Build a short-lived local HTTPS receiver with a private test CA.
 * Callers must set process.env.NODE_EXTRA_CA_CERTS to caPemPath before TLS
 * handshakes so Node trusts the receiver without disabling verification.
 */
export function materializeTrustedLocalHttpsMaterials(dir?: string): {
  dir: string;
  caPemPath: string;
  caPem: string;
  serverKeyPem: string;
  serverCertPem: string;
  untrustedKeyPem: string;
  untrustedCertPem: string;
} {
  const openssl = resolveOpenssl();
  const root = dir ?? mkdtempSync(join(tmpdir(), 'rg-https-'));
  mkdirSync(root, { recursive: true });

  const caKey = join(root, 'ca.key');
  const caPemPath = join(root, 'ca.pem');
  const serverKey = join(root, 'server.key');
  const serverCsr = join(root, 'server.csr');
  const serverPem = join(root, 'server.pem');
  const ext = join(root, 'server.ext');
  const rogueKey = join(root, 'rogue.key');
  const roguePem = join(root, 'rogue.pem');

  runOpenssl(
    openssl,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      caKey,
      '-out',
      caPemPath,
      '-days',
      '1',
      '-subj',
      '/CN=RateGuard Test CA',
    ],
    root,
  );

  writeFileSync(
    ext,
    'subjectAltName=IP:127.0.0.1,DNS:localhost\nbasicConstraints=CA:FALSE\n',
  );

  runOpenssl(
    openssl,
    [
      'req',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      serverKey,
      '-out',
      serverCsr,
      '-subj',
      '/CN=127.0.0.1',
    ],
    root,
  );
  runOpenssl(
    openssl,
    [
      'x509',
      '-req',
      '-in',
      serverCsr,
      '-CA',
      caPemPath,
      '-CAkey',
      caKey,
      '-CAcreateserial',
      '-out',
      serverPem,
      '-days',
      '1',
      '-extfile',
      ext,
    ],
    root,
  );

  // Self-signed cert that is NOT issued by the test CA (invalid trust path).
  runOpenssl(
    openssl,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      rogueKey,
      '-out',
      roguePem,
      '-days',
      '1',
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    root,
  );

  return {
    dir: root,
    caPemPath,
    caPem: readFileSync(caPemPath, 'utf8'),
    serverKeyPem: readFileSync(serverKey, 'utf8'),
    serverCertPem: readFileSync(serverPem, 'utf8'),
    untrustedKeyPem: readFileSync(rogueKey, 'utf8'),
    untrustedCertPem: readFileSync(roguePem, 'utf8'),
  };
}

export async function startTrustedHttpsReceiver(options: {
  key: string;
  cert: string;
  handler?: (req: IncomingMessage, res: ServerResponse) => void;
}): Promise<TrustedHttpsReceiver> {
  const hits: TrustedHttpsReceiver['hits'] = [];
  const server: Server = createServer(
    { key: options.key, cert: options.cert },
    (req, res) => {
      if (options.handler) {
        options.handler(req, res);
        hits.push({
          method: req.method,
          url: req.url,
          status: res.statusCode,
        });
        return;
      }
      res.writeHead(204);
      res.end();
      hits.push({ method: req.method, url: req.url, status: 204 });
    },
  );

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  return {
    url: `https://127.0.0.1:${address.port}/hook`,
    caPem: '',
    hits,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
