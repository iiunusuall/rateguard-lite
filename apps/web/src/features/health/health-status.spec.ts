import { describe, expect, it } from 'vitest';
import {
  checkBadgeVariant,
  healthCheckIsUp,
  overallBadgeVariant,
  resolvePlatformHealthViewState,
} from './health-status';

describe('health-status', () => {
  it('resolves loading, unavailable, operational, and degraded states', () => {
    expect(
      resolvePlatformHealthViewState({ isLoading: true, isError: false }),
    ).toBe('loading');
    expect(
      resolvePlatformHealthViewState({ isLoading: false, isError: true }),
    ).toBe('unavailable');
    expect(
      resolvePlatformHealthViewState({
        isLoading: false,
        isError: false,
        status: 'ok',
      }),
    ).toBe('operational');
    expect(
      resolvePlatformHealthViewState({
        isLoading: false,
        isError: false,
        status: 'degraded',
      }),
    ).toBe('degraded');
    expect(
      resolvePlatformHealthViewState({ isLoading: false, isError: false }),
    ).toBe('unavailable');
  });

  it('keeps last known status when a refetch fails', () => {
    expect(
      resolvePlatformHealthViewState({
        isLoading: false,
        isError: true,
        status: 'ok',
      }),
    ).toBe('operational');
    expect(
      resolvePlatformHealthViewState({
        isLoading: false,
        isError: true,
        status: 'degraded',
      }),
    ).toBe('degraded');
  });

  it('maps check and overall badge variants without inventing healthy data', () => {
    expect(healthCheckIsUp('up')).toBe(true);
    expect(healthCheckIsUp('down')).toBe(false);
    expect(overallBadgeVariant('ok')).toBe('success');
    expect(overallBadgeVariant('degraded')).toBe('warning');
    expect(checkBadgeVariant('up')).toBe('success');
    expect(checkBadgeVariant('down')).toBe('danger');
  });
});
