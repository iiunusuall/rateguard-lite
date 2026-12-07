/**
 * Fail-closed production network / CORS guards.
 * Pure functions so unit tests can cover startup policy without booting Nest.
 */

export class UnsafeProductionConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeProductionConfigError';
  }
}

export function assertSafeCorsConfiguration(
  nodeEnv: string,
  corsOrigin: string,
): void {
  const origin = corsOrigin.trim();
  if (nodeEnv !== 'production') {
    return;
  }
  if (!origin || origin === '*') {
    throw new UnsafeProductionConfigError(
      'CORS_ORIGIN=* (or empty) is not allowed in production when credentialed cookies are enabled. Set an explicit origin allowlist, e.g. https://app.example.com',
    );
  }
  if (origin.includes('*')) {
    throw new UnsafeProductionConfigError(
      'Wildcard CORS_ORIGIN values are not allowed in production. Set an explicit origin.',
    );
  }
}

export function assertSafeGatewayLoopbackConfiguration(
  nodeEnv: string,
  gatewayAllowLoopback: string | undefined,
): void {
  if (nodeEnv !== 'production') {
    return;
  }
  if (gatewayAllowLoopback === 'true') {
    throw new UnsafeProductionConfigError(
      'GATEWAY_ALLOW_LOOPBACK=true cannot be enabled when NODE_ENV=production',
    );
  }
}

export function resolveCorsOriginOption(
  corsOrigin: string,
): string | string[] {
  const trimmed = corsOrigin.trim();
  if (trimmed.includes(',')) {
    return trimmed.split(',').map((part) => part.trim()).filter(Boolean);
  }
  return trimmed;
}
