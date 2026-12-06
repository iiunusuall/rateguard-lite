import { Injectable } from '@nestjs/common';
import { ApiKey } from '@prisma/client';
import { RedisService } from '../../redis/redis.service';
import { FIXED_WINDOW_LUA } from './fixed-window.lua';

export type RateLimitDecision = {
  allowed: boolean;
  minuteLimit: number;
  minuteRemaining: number;
  minuteUsed: number;
  dayLimit: number;
  dayRemaining: number;
  dayUsed: number;
  retryAfterSeconds?: number;
  deniedBy?: 'minute' | 'day';
};

const MINUTE_TTL_SECONDS = 120;
const DAY_TTL_SECONDS = 60 * 60 * 26;

@Injectable()
export class RateLimitService {
  constructor(private readonly redis: RedisService) {}

  async consume(apiKey: ApiKey): Promise<RateLimitDecision> {
    const minuteBucket = this.formatUtc('minute');
    const dayBucket = this.formatUtc('day');

    const minuteKey = `rl:min:${apiKey.id}:${minuteBucket}`;
    const dayKey = `rl:day:${apiKey.id}:${dayBucket}`;

    const minuteLimit = apiKey.requestsPerMinute;
    const dayLimit = apiKey.requestsPerDay;

    const raw = (await this.redis.eval(
      FIXED_WINDOW_LUA,
      [minuteKey, dayKey],
      [minuteLimit, dayLimit, MINUTE_TTL_SECONDS, DAY_TTL_SECONDS],
    )) as Array<string | number>;

    const allowed = Number(raw[0]) === 1;
    const minuteUsed = Number(raw[1]);
    const dayUsed = Number(raw[2]);
    const reason = String(raw[3] || '');
    const retryAfter = Number(raw[4] || 0);

    return {
      allowed,
      minuteLimit,
      minuteUsed: Math.min(minuteUsed, minuteLimit),
      minuteRemaining: Math.max(minuteLimit - minuteUsed, 0),
      dayLimit,
      dayUsed: Math.min(dayUsed, dayLimit),
      dayRemaining: Math.max(dayLimit - dayUsed, 0),
      retryAfterSeconds: allowed
        ? undefined
        : retryAfter > 0
          ? retryAfter
          : reason === 'minute'
            ? 60
            : 3600,
      deniedBy: allowed
        ? undefined
        : reason === 'day'
          ? 'day'
          : 'minute',
    };
  }

  async peek(
    apiKey: ApiKey,
  ): Promise<Omit<RateLimitDecision, 'allowed' | 'retryAfterSeconds' | 'deniedBy'>> {
    const minuteBucket = this.formatUtc('minute');
    const dayBucket = this.formatUtc('day');

    const minuteKey = `rl:min:${apiKey.id}:${minuteBucket}`;
    const dayKey = `rl:day:${apiKey.id}:${dayBucket}`;

    const minuteRaw = await this.redis.get(minuteKey);
    const dayRaw = await this.redis.get(dayKey);

    const minuteUsed = minuteRaw ? parseInt(minuteRaw, 10) : 0;
    const dayUsed = dayRaw ? parseInt(dayRaw, 10) : 0;

    return {
      minuteLimit: apiKey.requestsPerMinute,
      minuteUsed,
      minuteRemaining: Math.max(apiKey.requestsPerMinute - minuteUsed, 0),
      dayLimit: apiKey.requestsPerDay,
      dayUsed,
      dayRemaining: Math.max(apiKey.requestsPerDay - dayUsed, 0),
    };
  }

  /** UTC Fixed Window buckets: minute = yyyyMMddHHmm, day = UTC calendar yyyyMMdd */
  formatUtc(kind: 'minute' | 'day', now: Date = new Date()): string {
    const y = now.getUTCFullYear();
    const m = String(now.getUTCMonth() + 1).padStart(2, '0');
    const d = String(now.getUTCDate()).padStart(2, '0');
    if (kind === 'day') {
      return `${y}${m}${d}`;
    }
    const h = String(now.getUTCHours()).padStart(2, '0');
    const min = String(now.getUTCMinutes()).padStart(2, '0');
    return `${y}${m}${d}${h}${min}`;
  }
}
