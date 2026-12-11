/**
 * Browser dashboard API base (cookie sessions) vs public Gateway origin (curl).
 */

export function resolveBrowserApiBase(env: {
  nodeEnv?: string;
  nextPublicApiUrl?: string;
}): string {
  const nodeEnv = env.nodeEnv ?? 'development';
  // Production (and `next build` / Vercel runtime): same-origin relative `/v1/...`
  // via the Next/Vercel rewrite. Ignore NEXT_PUBLIC_API_URL so an absolute Render
  // URL cannot break SameSite=Lax cookie auth.
  if (nodeEnv === 'production') {
    return '';
  }
  const explicit = env.nextPublicApiUrl?.trim();
  if (explicit !== undefined && explicit !== '') {
    return explicit.replace(/\/$/, '');
  }
  // Explicit empty string → relative (useful for local rewrite experiments).
  if (env.nextPublicApiUrl !== undefined && explicit === '') {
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
    return 'https://YOUR_RENDER_API_HOST';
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
