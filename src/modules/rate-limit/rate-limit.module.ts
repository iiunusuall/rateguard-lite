import { Module } from '@nestjs/common';
import { ApiKeysModule } from '../api-keys/api-keys.module';
import { RateLimitService } from './rate-limit.service';
import { ApiKeyRateLimitGuard } from './api-key-rate-limit.guard';

@Module({
  imports: [ApiKeysModule],
  providers: [RateLimitService, ApiKeyRateLimitGuard],
  exports: [RateLimitService, ApiKeyRateLimitGuard, ApiKeysModule],
})
export class RateLimitModule {}
