import { z } from 'zod';
import { parseEncryptionKey } from '../common/crypto/secret-box.util';
import {
  assertSafeCorsConfiguration,
  assertSafeGatewayLoopbackConfiguration,
  assertSafeTrustProxyConfiguration,
} from './production-guards';

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),
  PORT: z.string().default('3000'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('1h'),
  CORS_ORIGIN: z.string().default('http://localhost:3001'),
  AUTH_RATE_LIMIT_PER_MINUTE: z.string().default('20'),
  GATEWAY_ALLOW_LOOPBACK: z.enum(['true', 'false']).optional(),
  GATEWAY_MAX_BODY_BYTES: z.string().default('1048576'),
  ANALYTICS_RETENTION_DAYS: z.string().default('90'),
  INVITATION_EXPIRES_DAYS: z.string().default('7'),
  WEB_APP_URL: z.string().url().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.string().optional(),
  SMTP_SECURE: z.enum(['true', 'false']).optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  ENCRYPTION_KEY: z.string().optional(),
  WEBHOOK_DELIVERY_RETENTION_DAYS: z.string().optional(),
  TRUST_PROXY: z.enum(['true', 'false']).optional(),
  /**
   * Required when TRUST_PROXY=true. Comma-separated proxy IPs/CIDRs
   * (or Express named ranges: loopback, linklocal, uniquelocal).
   */
  TRUSTED_PROXIES: z.string().optional(),
  /** Explicit local/dev opt-in only. Rejected when NODE_ENV=production. */
  RATE_LIMIT_FAIL_OPEN: z.enum(['true', 'false']).optional(),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const message = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Environment validation failed: ${message}`);
  }

  const data = result.data;
  try {
    assertSafeCorsConfiguration(data.NODE_ENV, data.CORS_ORIGIN);
    assertSafeGatewayLoopbackConfiguration(
      data.NODE_ENV,
      data.GATEWAY_ALLOW_LOOPBACK,
    );
    assertSafeTrustProxyConfiguration(
      data.NODE_ENV,
      data.TRUST_PROXY,
      data.TRUSTED_PROXIES,
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unsafe production configuration';
    throw new Error(`Environment validation failed: ${message}`);
  }

  if (data.NODE_ENV === 'production' && data.RATE_LIMIT_FAIL_OPEN === 'true') {
    throw new Error(
      'Environment validation failed: RATE_LIMIT_FAIL_OPEN=true cannot be enabled when NODE_ENV=production',
    );
  }

  // Optional until webhooks or Upstream Bearer auth are configured.
  // A present but malformed key must fail startup so ciphertext is not written
  // with a key that cannot be decrypted later.
  if (data.ENCRYPTION_KEY?.trim()) {
    try {
      parseEncryptionKey(data.ENCRYPTION_KEY);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'ENCRYPTION_KEY is invalid';
      throw new Error(`Environment validation failed: ${message}`);
    }
  }

  return data;
}
