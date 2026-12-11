import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module';
import { UpstreamsController } from './upstreams.controller';
import { UpstreamsService } from './upstreams.service';
import { UpstreamHealthService } from './upstream-health.service';

@Module({
  imports: [OrganizationsModule],
  controllers: [UpstreamsController],
  providers: [UpstreamsService, UpstreamHealthService],
  exports: [UpstreamsService, UpstreamHealthService],
})
export class UpstreamsModule {}
