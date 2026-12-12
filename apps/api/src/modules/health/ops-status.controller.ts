import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OpsStatusService } from './ops-status.service';

@ApiTags('ops')
@Controller('v1/ops')
@UseGuards(JwtAuthGuard)
export class OpsStatusController {
  constructor(private readonly opsStatus: OpsStatusService) {}

  @Get('status')
  @ApiOperation({
    summary: 'Authenticated installation status',
    description:
      'Session required. Dependency latency, Prisma migration consistency, and whether ENCRYPTION_KEY is set. Does not return secrets.',
  })
  status() {
    return this.opsStatus.read();
  }
}
