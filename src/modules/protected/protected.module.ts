import { Module } from '@nestjs/common';
import { ProtectedController } from './protected.controller';
import { RateLimitModule } from '../rate-limit/rate-limit.module';

@Module({
  imports: [RateLimitModule],
  controllers: [ProtectedController],
})
export class ProtectedModule {}
