import { Module } from '@nestjs/common';
import { UsageService } from './usage.service';
import { UsageController } from './usage.controller';
import { ProjectUsageController } from './project-usage.controller';
import { ApiKeysModule } from '../api-keys/api-keys.module';
import { RateLimitModule } from '../rate-limit/rate-limit.module';
import { OrganizationsModule } from '../organizations/organizations.module';

@Module({
  imports: [ApiKeysModule, RateLimitModule, OrganizationsModule],
  controllers: [UsageController, ProjectUsageController],
  providers: [UsageService],
  exports: [UsageService],
})
export class UsageModule {}
