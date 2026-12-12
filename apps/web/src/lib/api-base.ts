/**
 * Browser dashboard API base (cookie sessions) vs public Gateway origin (curl).
 */

export function resolveBrowserApiBase(env: {
  nodeEnv?: string;
  nextPublicApiUrl?: string;
}): string {
  const nodeEnv = env.nodeEnv ?? 'development';
  const explicit = env.nextPublicApiUrl?.trim();
  // Explicit empty string → relative same-origin `/v1/...` (reverse-proxy or rewrite).
  if (env.nextPublicApiUrl !== undefined && explicit === '') {
    return '';
  }
  // Prefer an explicit browser API origin when set (self-hosted split hosts with CORS).
  if (explicit !== undefined && explicit !== '') {
    return explicit.replace(/\/$/, '');
  }
  // Production default: same-origin relative `/v1/...` (TLS reverse proxy or
  // RATEGUARD_API_PROXY_ORIGIN rewrite). Development defaults to local Nest.
  if (nodeEnv === 'production') {
    return '';
  }
  return 'http://localhost:3000';
}

/**
 * Public API origin for Gateway `curl` examples (X-API-Key). Independent of the
 * browser cookie API base so examples are not routed through the session proxy.
 */
export function resolveGatewayApiBase(env: {
  nodeEnv?: string;
  nextPublicGatewayApiUrl?: string;
  nextPublicApiUrl?: string;
}): string {
  const gateway = env.nextPublicGatewayApiUrl?.trim().replace(/\/$/, '');
  if (gateway) return gateway;

  const nodeEnv = env.nodeEnv ?? 'development';
  if (nodeEnv === 'production') {
    // Do not fall back to the relative browser base or a cookie-proxy path.
    return 'https://YOUR_PUBLIC_API_HOST';
  }

  const local = env.nextPublicApiUrl?.trim().replace(/\/$/, '');
  if (local) return local;
  return 'http://localhost:3000';
}

/** Join base + path where base may be '' (relative). */
export function joinApiUrl(base: string, path: string): string {
  if (!path.startsWith('/')) {
    return base ? `${base}/${path}` : `/${path}`;
  }
  return `${base}${path}`;
}
