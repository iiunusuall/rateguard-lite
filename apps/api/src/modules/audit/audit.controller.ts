import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { OrgRole } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgRolesGuard } from '../../common/guards/org-roles.guard';
import { RequireRoles } from '../../common/decorators/require-roles.decorator';
import { AuditService } from './audit.service';

@ApiTags('audit')
@Controller('v1/organizations/:orgId/audit-logs')
@UseGuards(JwtAuthGuard, OrgRolesGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  @ApiOperation({
    summary: 'List organization audit logs',
    description: 'OWNER and ADMIN only. Paginated; never includes secrets or invite tokens.',
  })
  list(
    @Param('orgId') orgId: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('action') action?: string,
    @Query('entityType') entityType?: string,
  ) {
    return this.auditService.listForOrganization(orgId, {
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 20,
      action: action?.trim() || undefined,
      entityType: entityType?.trim() || undefined,
    });
  }
}
