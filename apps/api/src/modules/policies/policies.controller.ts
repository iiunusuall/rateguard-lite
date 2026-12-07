import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { OrgRole } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgRolesGuard } from '../../common/guards/org-roles.guard';
import { RequireRoles } from '../../common/decorators/require-roles.decorator';
import {
  CurrentUser,
  type AuthUser,
} from '../../common/decorators/current-user.decorator';
import { PoliciesService } from './policies.service';
import { CreatePolicyDto } from './dto/create-policy.dto';
import { UpdatePolicyDto } from './dto/update-policy.dto';
import { SimulatePolicyDto } from './dto/simulate-policy.dto';

@ApiTags('policies')
@Controller('v1/organizations/:orgId/projects/:projectId/policies')
@UseGuards(JwtAuthGuard, OrgRolesGuard)
export class PoliciesController {
  constructor(private readonly policiesService: PoliciesService) {}

  @Post()
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  create(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Body() dto: CreatePolicyDto,
  ) {
    return this.policiesService.create(orgId, projectId, user.userId, dto);
  }

  /**
   * Dry-run evaluation for Policy Studio. Never touches Redis counters or
   * persists policy/rule changes.
   */
  @Post('simulate')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  simulate(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Body() dto: SimulatePolicyDto,
  ) {
    return this.policiesService.simulate(orgId, projectId, dto);
  }

  @Get()
  list(@Param('orgId') orgId: string, @Param('projectId') projectId: string) {
    return this.policiesService.list(orgId, projectId);
  }

  @Get(':policyId')
  getOne(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('policyId') policyId: string,
  ) {
    return this.policiesService.get(orgId, projectId, policyId);
  }

  @Patch(':policyId')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  update(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('policyId') policyId: string,
    @Body() dto: UpdatePolicyDto,
  ) {
    return this.policiesService.update(
      orgId,
      projectId,
      policyId,
      user.userId,
      dto,
    );
  }

  @Post(':policyId/activate')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  activate(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('policyId') policyId: string,
  ) {
    return this.policiesService.activate(orgId, projectId, policyId, user.userId);
  }

  @Post(':policyId/deactivate')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  deactivate(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('policyId') policyId: string,
  ) {
    return this.policiesService.deactivate(
      orgId,
      projectId,
      policyId,
      user.userId,
    );
  }

  @Post(':policyId/set-default')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  setDefault(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('policyId') policyId: string,
  ) {
    return this.policiesService.setDefault(
      orgId,
      projectId,
      policyId,
      user.userId,
    );
  }

  @Delete(':policyId')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('policyId') policyId: string,
  ) {
    return this.policiesService.remove(orgId, projectId, policyId, user.userId);
  }
}
