import { describe, expect, it } from 'vitest';
import { expirationForLifetime, getKeyLifecycle } from './lifecycle';

const now = Date.parse('2026-03-08T01:00:00Z');

describe('project API key lifecycle', () => {
  it('omits expiry for indefinite keys and computes finite lifetimes in UTC', () => {
    expect(expirationForLifetime(null, now)).toBeUndefined();
    expect(expirationForLifetime(7, now)).toBe('2026-03-15T01:00:00.000Z');
    expect(expirationForLifetime(30, now)).toBe('2026-04-07T01:00:00.000Z');
    expect(expirationForLifetime(90, now)).toBe('2026-06-06T01:00:00.000Z');
  });

  it('gives revoked keys precedence over expiration', () => {
    expect(getKeyLifecycle({ status: 'REVOKED', expiresAt: '2020-01-01' }, now))
      .toBe('revoked');
  });

  it('separates active, expiring soon, and expired keys at the boundaries', () => {
    expect(getKeyLifecycle({ status: 'ACTIVE', expiresAt: null }, now)).toBe('active');
    expect(getKeyLifecycle({ status: 'ACTIVE', expiresAt: '2026-03-15T01:00:00.001Z' }, now))
      .toBe('active');
    expect(getKeyLifecycle({ status: 'ACTIVE', expiresAt: '2026-03-15T01:00:00.000Z' }, now))
      .toBe('expiring');
    expect(getKeyLifecycle({ status: 'ACTIVE', expiresAt: '2026-03-08T01:00:00.000Z' }, now))
      .toBe('expired');
  });
});
