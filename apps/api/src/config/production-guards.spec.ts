import {
  UnsafeProductionConfigError,
  assertSafeCorsConfiguration,
  assertSafeGatewayLoopbackConfiguration,
  resolveCorsOriginOption,
} from './production-guards';
import { validateEnv } from './env.validation';

const baseEnv = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
  JWT_SECRET: 'x'.repeat(32),
};

describe('production-guards', () => {
  it('rejects CORS_ORIGIN=* in production', () => {
    expect(() =>
      assertSafeCorsConfiguration('production', '*'),
    ).toThrow(UnsafeProductionConfigError);
  });

  it('allows explicit origins in production', () => {
    expect(() =>
      assertSafeCorsConfiguration('production', 'https://app.example.com'),
    ).not.toThrow();
  });

  it('allows * in development', () => {
    expect(() => assertSafeCorsConfiguration('development', '*')).not.toThrow();
  });

  it('rejects GATEWAY_ALLOW_LOOPBACK in production', () => {
    expect(() =>
      assertSafeGatewayLoopbackConfiguration('production', 'true'),
    ).toThrow(UnsafeProductionConfigError);
  });

  it('allows loopback flag outside production', () => {
    expect(() =>
      assertSafeGatewayLoopbackConfiguration('test', 'true'),
    ).not.toThrow();
  });

  it('resolves comma-separated CORS allowlists', () => {
    expect(resolveCorsOriginOption('http://localhost:3001,https://app.example.com')).toEqual([
      'http://localhost:3001',
      'https://app.example.com',
    ]);
  });

  it('validateEnv fails startup for unsafe production CORS', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        CORS_ORIGIN: '*',
      }),
    ).toThrow(/CORS_ORIGIN/);
  });

  it('validateEnv fails startup for production loopback', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://app.example.com',
        GATEWAY_ALLOW_LOOPBACK: 'true',
      }),
    ).toThrow(/GATEWAY_ALLOW_LOOPBACK/);
  });

  it('validateEnv accepts safe production config', () => {
    const env = validateEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://app.example.com',
    });
    expect(env.CORS_ORIGIN).toBe('https://app.example.com');
  });
});
