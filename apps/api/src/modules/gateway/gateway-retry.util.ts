const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export type RetryPolicy = {
  maxAttempts: number;
  maxElapsedMs: number;
  baseDelayMs: number;
  maxDelayMs: number;
};

export const DEFAULT_GATEWAY_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  maxElapsedMs: 2_000,
  baseDelayMs: 40,
  maxDelayMs: 400,
};

export function isIdempotentMethod(method: string): boolean {
  return IDEMPOTENT_METHODS.has(method.toUpperCase());
}

/** Transport / gateway-level failures that may be retried for idempotent methods. */
export function isRetryableUpstreamStatus(statusCode: number): boolean {
  return statusCode === 502 || statusCode === 503 || statusCode === 504;
}

export function computeRetryDelayMs(
  attemptIndex: number,
  policy: RetryPolicy,
  random: () => number = Math.random,
): number {
  const exp = Math.min(
    policy.maxDelayMs,
    policy.baseDelayMs * 2 ** Math.max(0, attemptIndex),
  );
  const jitter = Math.floor(random() * policy.baseDelayMs);
  return Math.min(policy.maxDelayMs, exp + jitter);
}

export function shouldRetryAttempt(input: {
  method: string;
  attempt: number;
  elapsedMs: number;
  policy?: RetryPolicy;
  kind: 'transport' | 'status';
  statusCode?: number;
}): boolean {
  const policy = input.policy ?? DEFAULT_GATEWAY_RETRY_POLICY;
  if (!isIdempotentMethod(input.method)) {
    return false;
  }
  if (input.attempt + 1 >= policy.maxAttempts) {
    return false;
  }
  if (input.elapsedMs >= policy.maxElapsedMs) {
    return false;
  }
  if (input.kind === 'status') {
    return isRetryableUpstreamStatus(input.statusCode ?? 0);
  }
  return true;
}
