import { Module } from '@nestjs/common';
import { ApiKeysModule } from '../api-keys/api-keys.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { RateLimitService } from './rate-limit.service';
import { ApiKeyRateLimitGuard } from './api-key-rate-limit.guard';
import { RateLimitRulesService } from './rate-limit-rules.service';
import { RateLimitRulesController } from './rate-limit-rules.controller';

@Module({
  imports: [ApiKeysModule, AnalyticsModule, OrganizationsModule],
  controllers: [RateLimitRulesController],
  providers: [RateLimitService, ApiKeyRateLimitGuard, RateLimitRulesService],
  exports: [
    RateLimitService,
    ApiKeyRateLimitGuard,
    RateLimitRulesService,
    ApiKeysModule,
    AnalyticsModule,
  ],
})
export class RateLimitModule {}
