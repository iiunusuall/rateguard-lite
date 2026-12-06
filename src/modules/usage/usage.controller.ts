import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { UsageService } from './usage.service';

@Controller('v1/api-keys')
@UseGuards(JwtAuthGuard)
export class UsageController {
  constructor(private readonly usageService: UsageService) {}

  @Get(':id/usage')
  usage(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.usageService.getUsage(user.userId, id);
  }
}
