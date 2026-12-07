import { Module, forwardRef } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module';
import { WebhooksModule } from '../webhooks/webhooks.module';
import { AnalyticsCollector } from './analytics.collector';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

@Module({
  imports: [OrganizationsModule, forwardRef(() => WebhooksModule)],
  controllers: [AnalyticsController],
  providers: [AnalyticsCollector, AnalyticsService],
  exports: [AnalyticsCollector, AnalyticsService],
})
export class AnalyticsModule {}
