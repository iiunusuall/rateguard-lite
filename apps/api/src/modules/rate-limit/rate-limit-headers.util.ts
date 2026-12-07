import type { Response } from 'express';
import type { RateLimitDecision } from './rate-limit.types';

/**
 * Apply legacy X-RateLimit-* and IETF RateLimit-* headers.
 * Never includes Redis keys or secrets.
 */
export function applyRateLimitHeaders(
  response: Response,
  decision: RateLimitDecision,
): void {
  response.setHeader('X-RateLimit-Limit-Minute', String(decision.minuteLimit));
  response.setHeader(
    'X-RateLimit-Remaining-Minute',
    String(decision.minuteRemaining),
  );
  response.setHeader('X-RateLimit-Limit-Day', String(decision.dayLimit));
  response.setHeader(
    'X-RateLimit-Remaining-Day',
    String(decision.dayRemaining),
  );
  response.setHeader(
    'X-RateLimit-Window-Short-Seconds',
    String(decision.shortWindowSeconds),
  );
  response.setHeader(
    'X-RateLimit-Window-Long-Seconds',
    String(decision.longWindowSeconds),
  );
  if (decision.policyId) {
    response.setHeader('X-RateLimit-Policy-Id', decision.policyId);
  }

  // IETF-style headers reflecting the tightest applicable window.
  response.setHeader('RateLimit-Limit', String(decision.primaryLimit));
  response.setHeader('RateLimit-Remaining', String(decision.primaryRemaining));
  response.setHeader('RateLimit-Reset', String(decision.primaryResetSeconds));

  if (decision.windows.length > 0) {
    // Compact policy description without internal key material.
    const policy = decision.windows
      .map((w) => `${w.id};w=${w.windowSeconds};l=${w.limit}`)
      .join(', ');
    response.setHeader('RateLimit-Policy', policy.slice(0, 512));
  }

  if (!decision.allowed && decision.retryAfterSeconds) {
    response.setHeader('Retry-After', String(decision.retryAfterSeconds));
  }
}
