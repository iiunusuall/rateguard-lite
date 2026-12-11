/**
 * Fixed server-side API origin for Vercel → Render `/v1/*` rewrites.
 * Must be an absolute https origin with no path, query, userinfo, or wildcards.
 */

export type ApiProxyRewrite = {
  source: string;
  destination: string;
};

export function normalizeApiProxyOrigin(
  raw: string | undefined | null,
): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(
      'RATEGUARD_API_PROXY_ORIGIN must be an absolute https URL (e.g. https://api.example.onrender.com)',
    );
  }

  if (url.protocol === 'http:') {
    throw new Error(
      'RATEGUARD_API_PROXY_ORIGIN must use https: (http: is not allowed, including localhost)',
    );
  }
  if (url.protocol !== 'https:') {
    throw new Error(
      'RATEGUARD_API_PROXY_ORIGIN must use https: (no other schemes)',
    );
  }
  if (url.username || url.password) {
    throw new Error(
      'RATEGUARD_API_PROXY_ORIGIN must not include credentials in the URL',
    );
  }
  if ((url.pathname && url.pathname !== '/') || url.search || url.hash) {
    throw new Error(
      'RATEGUARD_API_PROXY_ORIGIN must be an origin only (no path, query, or fragment)',
    );
  }
  if (url.hostname.includes('*')) {
    throw new Error('RATEGUARD_API_PROXY_ORIGIN must not contain wildcards');
  }

  return `${url.protocol}//${url.host}`;
}

/**
 * On Vercel, the proxy origin is required so `/v1` same-origin requests rewrite
 * to a fixed Render host. Local builds without VERCEL leave rewrites empty.
 */
export function resolveApiProxyOriginForNextConfig(env: {
  vercel?: string;
  rateguardApiProxyOrigin?: string;
}): string | null {
  const origin = normalizeApiProxyOrigin(env.rateguardApiProxyOrigin);
  if (env.vercel === '1' && !origin) {
    throw new Error(
      'RATEGUARD_API_PROXY_ORIGIN is required on Vercel. Set it to your Render API origin only (e.g. https://your-service.onrender.com), with no path.',
    );
  }
  return origin;
}

/** Narrow rewrite: only `/v1/...` → fixed origin `/v1/...` (not an open proxy). */
export function buildV1ApiRewrites(
  proxyOrigin: string | null,
): ApiProxyRewrite[] {
  if (!proxyOrigin) return [];
  return [
    {
      source: '/v1/:path*',
      destination: `${proxyOrigin}/v1/:path*`,
    },
  ];
}
