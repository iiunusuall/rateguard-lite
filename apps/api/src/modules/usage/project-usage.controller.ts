import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { OrgRole } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgRolesGuard } from '../../common/guards/org-roles.guard';
import { RequireRoles } from '../../common/decorators/require-roles.decorator';
import { UsageService } from './usage.service';

@ApiTags('usage')
@Controller('v1/organizations/:orgId/projects/:projectId/usage')
@UseGuards(JwtAuthGuard, OrgRolesGuard)
@RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
export class ProjectUsageController {
  constructor(private readonly usageService: UsageService) {}

  @Get('overview')
  @ApiOperation({
    summary: 'Project rate-limit and quota usage overview',
    description:
      'Returns paginated per-key Redis window usage for the project. Live counters require Redis. Advanced windows require Phase 7 schema. Does not invent historical usage.',
  })
  overview(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.usageService.getProjectOverview(
      orgId,
      projectId,
      page ? Number(page) : 1,
      pageSize ? Number(pageSize) : 20,
    );
  }
}
