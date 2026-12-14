import { BadRequestException, Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { OrgRole } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgRolesGuard } from '../../common/guards/org-roles.guard';
import { RequireRoles } from '../../common/decorators/require-roles.decorator';
import { AuditService } from './audit.service';

const ISO_UTC_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function parseBound(name: 'from' | 'to', value: unknown): Date | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !ISO_UTC_MS.test(value)) {
    throw new BadRequestException(`${name} must be a single UTC timestamp with milliseconds`);
  }
  const date = new Date(value);
  // Date can normalize impossible calendar values instead of rejecting them.
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== value) {
    throw new BadRequestException(`${name} is not a valid calendar timestamp`);
  }
  return date;
}

@ApiTags('audit')
@Controller('v1/organizations/:orgId/audit-logs')
@UseGuards(JwtAuthGuard, OrgRolesGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  @ApiOperation({
    summary: 'List organization audit logs',
    description:
      'OWNER and ADMIN only. Optional UTC timestamps with milliseconds: from is inclusive and to is exclusive.',
  })
  list(
    @Param('orgId') orgId: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('action') action?: string,
    @Query('entityType') entityType?: string,
    @Query('from') rawFrom?: unknown,
    @Query('to') rawTo?: unknown,
  ) {
    const from = parseBound('from', rawFrom);
    const to = parseBound('to', rawTo);
    if (from && to && from >= to) {
      throw new BadRequestException('from must be earlier than to');
    }
    return this.auditService.listForOrganization(orgId, {
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 20,
      action: action?.trim() || undefined,
      entityType: entityType?.trim() || undefined,
      from,
      to,
    });
  }
}
