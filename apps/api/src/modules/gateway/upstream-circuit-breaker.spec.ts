import { UpstreamCircuitBreakerRegistry } from './upstream-circuit-breaker';

describe('UpstreamCircuitBreakerRegistry', () => {
  it('opens after consecutive failures and isolates upstreams', () => {
    const registry = new UpstreamCircuitBreakerRegistry({
      failureThreshold: 3,
      openMs: 1_000,
    });

    expect(registry.tryAcquire('a')).toBe(true);
    registry.recordFailure('a', 1_000);
    registry.recordFailure('a', 1_001);
    expect(registry.getState('a')).toBe('CLOSED');
    registry.recordFailure('a', 1_002);
    expect(registry.getState('a', 1_002)).toBe('OPEN');
    expect(registry.tryAcquire('a', 1_002)).toBe(false);

    // Unrelated upstream remains closed.
    expect(registry.tryAcquire('b', 1_002)).toBe(true);
    expect(registry.getState('b')).toBe('CLOSED');
  });

  it('transitions OPEN → HALF_OPEN → CLOSED on success', () => {
    const registry = new UpstreamCircuitBreakerRegistry({
      failureThreshold: 2,
      openMs: 100,
    });
    registry.recordFailure('u', 0);
    registry.recordFailure('u', 1);
    expect(registry.getState('u', 1)).toBe('OPEN');
    expect(registry.getState('u', 150)).toBe('HALF_OPEN');
    expect(registry.tryAcquire('u', 150)).toBe(true);
    registry.recordSuccess('u');
    expect(registry.getState('u', 160)).toBe('CLOSED');
  });

  it('re-opens from HALF_OPEN on failure', () => {
    const registry = new UpstreamCircuitBreakerRegistry({
      failureThreshold: 1,
      openMs: 50,
    });
    registry.recordFailure('u', 0);
    expect(registry.getState('u', 60)).toBe('HALF_OPEN');
    registry.recordFailure('u', 61);
    expect(registry.getState('u', 61)).toBe('OPEN');
  });

  it('keeps circuit state process-local (separate registries do not share state)', () => {
    const left = new UpstreamCircuitBreakerRegistry({
      failureThreshold: 1,
      openMs: 30_000,
    });
    const right = new UpstreamCircuitBreakerRegistry({
      failureThreshold: 1,
      openMs: 30_000,
    });
    left.recordFailure('shared-upstream', 1);
    expect(left.getState('shared-upstream', 1)).toBe('OPEN');
    expect(right.getState('shared-upstream', 1)).toBe('CLOSED');
    expect(right.tryAcquire('shared-upstream', 1)).toBe(true);
  });

  it('allows only one HALF_OPEN probe at a time', () => {
    const registry = new UpstreamCircuitBreakerRegistry({
      failureThreshold: 1,
      openMs: 10,
    });
    registry.recordFailure('u', 0);
    expect(registry.getState('u', 20)).toBe('HALF_OPEN');
    expect(registry.tryAcquire('u', 20)).toBe(true);
    expect(registry.tryAcquire('u', 20)).toBe(false);
    expect(registry.tryAcquire('u', 21)).toBe(false);
  });

  it('releases the HALF_OPEN probe after success so later requests proceed', () => {
    const registry = new UpstreamCircuitBreakerRegistry({
      failureThreshold: 1,
      openMs: 10,
    });
    registry.recordFailure('u', 0);
    expect(registry.tryAcquire('u', 20)).toBe(true);
    registry.recordSuccess('u');
    expect(registry.getState('u', 21)).toBe('CLOSED');
    expect(registry.tryAcquire('u', 21)).toBe(true);
    expect(registry.tryAcquire('u', 21)).toBe(true);
  });

  it('releases the HALF_OPEN probe after failure and re-opens the circuit', () => {
    const registry = new UpstreamCircuitBreakerRegistry({
      failureThreshold: 1,
      openMs: 10,
    });
    registry.recordFailure('u', 0);
    expect(registry.tryAcquire('u', 20)).toBe(true);
    registry.recordFailure('u', 21);
    expect(registry.getState('u', 21)).toBe('OPEN');
    expect(registry.tryAcquire('u', 21)).toBe(false);
    expect(registry.getState('u', 40)).toBe('HALF_OPEN');
    expect(registry.tryAcquire('u', 40)).toBe(true);
  });

  it('releases an unfinished HALF_OPEN probe without closing the circuit', () => {
    const registry = new UpstreamCircuitBreakerRegistry({
      failureThreshold: 1,
      openMs: 10,
    });
    registry.recordFailure('u', 0);
    expect(registry.tryAcquire('u', 20)).toBe(true);
    registry.releaseProbe('u');
    expect(registry.getState('u', 21)).toBe('HALF_OPEN');
    expect(registry.tryAcquire('u', 21)).toBe(true);
  });
});
