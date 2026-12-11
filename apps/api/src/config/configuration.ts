import {
  assertSafeTrustProxyConfiguration,
  parseTrustedProxies,
} from './production-guards';

/**
 * Nest config factory. TRUSTED_PROXIES is stored in canonical form when
 * TRUST_PROXY=true so consumers cannot accidentally pass raw mapped-IPv6
 * literals to Express (H1 / Phase 10.2.6 follow-up).
 */
export default () => {
  const trustProxy = process.env.TRUST_PROXY === 'true';
  const rawTrustedProxies = parseTrustedProxies(process.env.TRUSTED_PROXIES);
  const trustedProxies = trustProxy
    ? assertSafeTrustProxyConfiguration(
        process.env.NODE_ENV ?? 'development',
        'true',
        rawTrustedProxies.join(','),
      )
    : rawTrustedProxies;

  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: parseInt(process.env.PORT ?? '3000', 10),
    databaseUrl: process.env.DATABASE_URL,
    redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
    jwt: {
      secret: process.env.JWT_SECRET,
      expiresIn: process.env.JWT_EXPIRES_IN ?? '1h',
    },
    corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3001',
    /**
     * When true (and TRUSTED_PROXIES is set), Express trusts X-Forwarded-For only
     * from those proxy addresses/CIDRs (CLIENT_IP rate-limit rules).
     */
    trustProxy,
    trustedProxies,
    authRateLimitPerMinute: parseInt(
      process.env.AUTH_RATE_LIMIT_PER_MINUTE ?? '20',
      10,
    ),
    /**
     * When true, Redis outages for gateway/auth rate limits fail open.
     * Default false (fail closed). Forbidden in production via env validation.
     */
    rateLimitFailOpen: process.env.RATE_LIMIT_FAIL_OPEN === 'true',
    gateway: {
      // Never allow loopback in production, even if the env var is set.
      allowLoopback:
        process.env.NODE_ENV !== 'production' &&
        (process.env.NODE_ENV === 'test' ||
          process.env.GATEWAY_ALLOW_LOOPBACK === 'true'),
      maxBodyBytes: parseInt(
        process.env.GATEWAY_MAX_BODY_BYTES ?? `${1024 * 1024}`,
        10,
      ),
    },
    analytics: {
      retentionDays: parseInt(process.env.ANALYTICS_RETENTION_DAYS ?? '90', 10),
    },
    invitations: {
      expiresDays: parseInt(process.env.INVITATION_EXPIRES_DAYS ?? '7', 10),
      // Prefer WEB_APP_URL for invite links; never derive links from request Host headers.
      webOrigin:
        process.env.WEB_APP_URL ??
        process.env.CORS_ORIGIN ??
        'http://localhost:3001',
    },
    smtp: {
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT ?? '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
      from: process.env.SMTP_FROM,
    },
    encryption: {
      // 32-byte key as base64 or 64-char hex. Encrypts webhook signing secrets
      // and Upstream Bearer tokens at rest. Never reuse JWT_SECRET.
      key: process.env.ENCRYPTION_KEY,
    },
    webhooks: {
      // Opportunistic prune of WebhookDeliveryAttempt rows. Default 30 days.
      deliveryRetentionDays: parseInt(
        process.env.WEBHOOK_DELIVERY_RETENTION_DAYS ?? '30',
        10,
      ),
    },
  };
};
