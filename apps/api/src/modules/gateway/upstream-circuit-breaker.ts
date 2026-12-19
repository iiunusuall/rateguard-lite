export type CircuitBreakerState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export type CircuitBreakerOptions = {
  /** Consecutive failures before opening. */
  failureThreshold: number;
  /** How long to stay OPEN before allowing a half-open probe. */
  openMs: number;
};

type BreakerEntry = {
  state: CircuitBreakerState;
  consecutiveFailures: number;
  openedAtMs: number | null;
  probeInFlight: boolean;
};

const DEFAULTS: CircuitBreakerOptions = {
  failureThreshold: 5,
  openMs: 30_000,
};

/**
 * In-process circuit breaker keyed by upstream id.
 * Isolates unhealthy upstreams without distributed coordination.
 */
export class UpstreamCircuitBreakerRegistry {
  private readonly breakers = new Map<string, BreakerEntry>();

  constructor(private readonly options: CircuitBreakerOptions = DEFAULTS) {}

  getState(upstreamId: string, nowMs = Date.now()): CircuitBreakerState {
    const entry = this.ensure(upstreamId);
    this.maybeTransitionToHalfOpen(entry, nowMs);
    return entry.state;
  }

  /** @returns false when the request must fail fast. */
  tryAcquire(upstreamId: string, nowMs = Date.now()): boolean {
    const entry = this.ensure(upstreamId);
    this.maybeTransitionToHalfOpen(entry, nowMs);
    if (entry.state === 'OPEN') {
      return false;
    }
    if (entry.state === 'HALF_OPEN') {
      if (entry.probeInFlight) {
        return false;
      }
      entry.probeInFlight = true;
      return true;
    }
    return true;
  }

  recordSuccess(upstreamId: string): void {
    const entry = this.ensure(upstreamId);
    entry.state = 'CLOSED';
    entry.consecutiveFailures = 0;
    entry.openedAtMs = null;
    entry.probeInFlight = false;
  }

  recordFailure(upstreamId: string, nowMs = Date.now()): void {
    const entry = this.ensure(upstreamId);
    entry.probeInFlight = false;
    if (entry.state === 'HALF_OPEN') {
      entry.state = 'OPEN';
      entry.openedAtMs = nowMs;
      entry.consecutiveFailures = this.options.failureThreshold;
      return;
    }
    entry.consecutiveFailures += 1;
    if (entry.consecutiveFailures >= this.options.failureThreshold) {
      entry.state = 'OPEN';
      entry.openedAtMs = nowMs;
    }
  }

  /** Drop an in-flight HALF_OPEN probe without recording success or failure. */
  releaseProbe(upstreamId: string): void {
    const entry = this.breakers.get(upstreamId);
    if (!entry) {
      return;
    }
    entry.probeInFlight = false;
  }

  /** Milliseconds until OPEN may become HALF_OPEN; 0 if not OPEN. */
  retryAfterSeconds(upstreamId: string, nowMs = Date.now()): number {
    const entry = this.ensure(upstreamId);
    if (entry.state === 'HALF_OPEN' && entry.probeInFlight) {
      return 1;
    }
    if (entry.state !== 'OPEN' || entry.openedAtMs == null) {
      return 0;
    }
    const remainingMs = entry.openedAtMs + this.options.openMs - nowMs;
    return Math.max(1, Math.ceil(remainingMs / 1000));
  }

  resetForTests(): void {
    this.breakers.clear();
  }

  private ensure(upstreamId: string): BreakerEntry {
    let entry = this.breakers.get(upstreamId);
    if (!entry) {
      entry = {
        state: 'CLOSED',
        consecutiveFailures: 0,
        openedAtMs: null,
        probeInFlight: false,
      };
      this.breakers.set(upstreamId, entry);
    }
    return entry;
  }

  private maybeTransitionToHalfOpen(entry: BreakerEntry, nowMs: number): void {
    if (entry.state !== 'OPEN' || entry.openedAtMs == null) {
      return;
    }
    if (nowMs - entry.openedAtMs >= this.options.openMs) {
      entry.state = 'HALF_OPEN';
      entry.probeInFlight = false;
    }
  }
}

/** Shared process-local registry for GatewayService. */
export const gatewayCircuitBreakers = new UpstreamCircuitBreakerRegistry();
