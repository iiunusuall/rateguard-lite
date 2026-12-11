import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { OrgRole } from '@prisma/client';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgRolesGuard } from '../../common/guards/org-roles.guard';
import { RequireRoles } from '../../common/decorators/require-roles.decorator';
import {
  CurrentUser,
  type AuthUser,
} from '../../common/decorators/current-user.decorator';
import { UpstreamsService } from './upstreams.service';
import { UpstreamHealthService } from './upstream-health.service';
import { CreateUpstreamDto } from './dto/create-upstream.dto';
import { UpdateUpstreamDto } from './dto/update-upstream.dto';

type RequestWithMembership = Request & {
  membership?: { role: OrgRole };
};

@ApiTags('upstreams')
@Controller('v1/organizations/:orgId/projects/:projectId/upstreams')
@UseGuards(JwtAuthGuard, OrgRolesGuard)
export class UpstreamsController {
  constructor(
    private readonly upstreamsService: UpstreamsService,
    private readonly upstreamHealthService: UpstreamHealthService,
  ) {}

  @Post()
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  create(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Body() dto: CreateUpstreamDto,
    @Req() request: RequestWithMembership,
  ) {
    return this.upstreamsService.create(
      orgId,
      projectId,
      user.userId,
      dto,
      request.membership?.role ?? OrgRole.MEMBER,
    );
  }

  @Get()
  list(@Param('orgId') orgId: string, @Param('projectId') projectId: string) {
    return this.upstreamsService.list(orgId, projectId);
  }

  @Get(':upstreamId')
  getOne(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('upstreamId') upstreamId: string,
  ) {
    return this.upstreamsService.get(orgId, projectId, upstreamId);
  }

  @Patch(':upstreamId')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  update(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('upstreamId') upstreamId: string,
    @Body() dto: UpdateUpstreamDto,
    @Req() request: RequestWithMembership,
  ) {
    return this.upstreamsService.update(
      orgId,
      projectId,
      upstreamId,
      user.userId,
      dto,
      request.membership?.role ?? OrgRole.MEMBER,
    );
  }

  @Post(':upstreamId/health-check')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  async healthCheck(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('upstreamId') upstreamId: string,
  ) {
    const probe = await this.upstreamHealthService.probe(
      orgId,
      projectId,
      upstreamId,
    );
    return {
      ...probe,
      lastHealthCheckAt: probe.lastHealthCheckAt.toISOString(),
      lastHealthSuccessAt: probe.lastHealthSuccessAt?.toISOString() ?? null,
      lastHealthFailureAt: probe.lastHealthFailureAt?.toISOString() ?? null,
    };
  }

  @Post(':upstreamId/activate')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  activate(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('upstreamId') upstreamId: string,
  ) {
    return this.upstreamsService.activate(
      orgId,
      projectId,
      upstreamId,
      user.userId,
    );
  }

  @Post(':upstreamId/deactivate')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  deactivate(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('upstreamId') upstreamId: string,
  ) {
    return this.upstreamsService.deactivate(
      orgId,
      projectId,
      upstreamId,
      user.userId,
    );
  }

  @Delete(':upstreamId')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('upstreamId') upstreamId: string,
  ) {
    return this.upstreamsService.remove(
      orgId,
      projectId,
      upstreamId,
      user.userId,
    );
  }
}
