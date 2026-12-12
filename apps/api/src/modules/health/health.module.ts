import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { OpsStatusController } from './ops-status.controller';
import { OpsStatusService } from './ops-status.service';

@Module({
  controllers: [HealthController, OpsStatusController],
  providers: [OpsStatusService],
})
export class HealthModule {}
