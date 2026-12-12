import { describe, expect, it } from 'vitest';
import {
  joinApiUrl,
  resolveBrowserApiBase,
  resolveGatewayApiBase,
} from './api-base';

describe('resolveBrowserApiBase', () => {
  it('defaults to relative empty base in production when unset (same-origin /v1)', () => {
    expect(resolveBrowserApiBase({ nodeEnv: 'production' })).toBe('');
  });

  it('honors NEXT_PUBLIC_API_URL in production for self-hosted split hosts', () => {
    expect(
      resolveBrowserApiBase({
        nodeEnv: 'production',
        nextPublicApiUrl: 'https://api.example.com/',
      }),
    ).toBe('https://api.example.com');
  });

  it('defaults to localhost Nest API in development', () => {
    expect(resolveBrowserApiBase({ nodeEnv: 'development' })).toBe(
      'http://localhost:3000',
    );
  });

  it('honors NEXT_PUBLIC_API_URL in development', () => {
    expect(
      resolveBrowserApiBase({
        nodeEnv: 'development',
        nextPublicApiUrl: 'http://127.0.0.1:3000/',
      }),
    ).toBe('http://127.0.0.1:3000');
  });

  it('allows explicit empty NEXT_PUBLIC_API_URL for relative same-origin /v1', () => {
    expect(
      resolveBrowserApiBase({
        nodeEnv: 'development',
        nextPublicApiUrl: '',
      }),
    ).toBe('');
    expect(
      resolveBrowserApiBase({
        nodeEnv: 'production',
        nextPublicApiUrl: '',
      }),
    ).toBe('');
  });
});

describe('resolveGatewayApiBase', () => {
  it('prefers NEXT_PUBLIC_GATEWAY_API_URL over browser API URL', () => {
    expect(
      resolveGatewayApiBase({
        nodeEnv: 'production',
        nextPublicGatewayApiUrl: 'https://api.example.onrender.com/',
        nextPublicApiUrl: 'http://localhost:3000',
      }),
    ).toBe('https://api.example.onrender.com');
  });

  it('does not use relative browser base for production gateway curls', () => {
    expect(
      resolveGatewayApiBase({
        nodeEnv: 'production',
      }),
    ).toBe('https://YOUR_PUBLIC_API_HOST');
  });

  it('falls back to NEXT_PUBLIC_API_URL then localhost in development', () => {
    expect(
      resolveGatewayApiBase({
        nodeEnv: 'development',
        nextPublicApiUrl: 'http://localhost:3000/',
      }),
    ).toBe('http://localhost:3000');
    expect(resolveGatewayApiBase({ nodeEnv: 'development' })).toBe(
      'http://localhost:3000',
    );
  });
});

describe('joinApiUrl', () => {
  it('keeps relative /v1 paths when base is empty', () => {
    expect(joinApiUrl('', '/v1/auth/login')).toBe('/v1/auth/login');
  });

  it('prefixes absolute local bases', () => {
    expect(joinApiUrl('http://localhost:3000', '/v1/auth/me')).toBe(
      'http://localhost:3000/v1/auth/me',
    );
  });
});
