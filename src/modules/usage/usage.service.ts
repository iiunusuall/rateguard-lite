import { Injectable } from '@nestjs/common';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { RateLimitService } from '../rate-limit/rate-limit.service';

@Injectable()
export class UsageService {
  constructor(
    private readonly apiKeysService: ApiKeysService,
    private readonly rateLimitService: RateLimitService,
  ) {}

  async getUsage(userId: string, apiKeyId: string) {
    const apiKey = await this.apiKeysService.findOwnedEntity(userId, apiKeyId);
    const usage = await this.rateLimitService.peek(apiKey);

    return {
      apiKeyId: apiKey.id,
      status: apiKey.status,
      lastUsedAt: apiKey.lastUsedAt,
      limits: {
        requestsPerMinute: apiKey.requestsPerMinute,
        requestsPerDay: apiKey.requestsPerDay,
      },
      current: {
        minuteUsed: usage.minuteUsed,
        minuteRemaining: usage.minuteRemaining,
        dayUsed: usage.dayUsed,
        dayRemaining: usage.dayRemaining,
      },
    };
  }
}
