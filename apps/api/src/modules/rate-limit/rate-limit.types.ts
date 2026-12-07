export type RateLimitWindowSpec = {
  /** Stable id for headers / deny reason (e.g. short, long, burst, quota, rule:<id>). */
  id: string;
  limit: number;
  windowSeconds: number;
  /** Redis key subject segment after scope prefix. */
  subjectKey: string;
};

export type ExtraWindowConfig = {
  name?: string;
  limit: number;
  windowSeconds: number;
};

export type EffectiveRateLimits = {
  shortLimit: number;
  shortWindowSeconds: number;
  longLimit: number;
  longWindowSeconds: number;
  policyId: string | null;
  source: 'api_key_policy' | 'project_default' | 'legacy';
  /** Backward-compatible aliases used by existing headers/clients. */
  minuteLimit: number;
  dayLimit: number;
  /** Ordered windows that will all be enforced (AND). */
  windows: RateLimitWindowSpec[];
  burstLimit: number | null;
  burstWindowSeconds: number | null;
  quotaLimit: number | null;
  quotaPeriodSeconds: number | null;
};

export type WindowUsage = {
  id: string;
  limit: number;
  used: number;
  remaining: number;
  windowSeconds: number;
  resetSeconds: number;
};

export type RateLimitDecision = {
  allowed: boolean;
  minuteLimit: number;
  minuteRemaining: number;
  minuteUsed: number;
  dayLimit: number;
  dayRemaining: number;
  dayUsed: number;
  shortWindowSeconds: number;
  longWindowSeconds: number;
  policyId: string | null;
  source: EffectiveRateLimits['source'];
  windows: WindowUsage[];
  /** Tightest remaining among enforced windows (for IETF RateLimit-Remaining). */
  primaryLimit: number;
  primaryRemaining: number;
  primaryResetSeconds: number;
  retryAfterSeconds?: number;
  /** Legacy deny dimension for existing clients. */
  deniedBy?: 'minute' | 'day' | 'burst' | 'quota' | 'rule' | 'window';
  deniedWindowId?: string;
};

export type ConsumeContext = {
  method: string;
  path: string;
  /** Express req.ip (respects trust proxy when enabled). */
  clientIp: string | null;
};
