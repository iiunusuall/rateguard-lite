import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { OrgRole } from '@prisma/client';
import { ApiKeysService } from './api-keys.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgRolesGuard } from '../../common/guards/org-roles.guard';
import { RequireRoles } from '../../common/decorators/require-roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { CreateApiKeyDto } from './dto/create-api-key.dto';
import { UpdateApiKeyDto } from './dto/update-api-key.dto';

@ApiTags('api-keys')
@Controller()
export class ApiKeysController {
  constructor(private readonly apiKeysService: ApiKeysService) {}

  // Project-scoped routes (Phase 1 primary)
  @Post('v1/organizations/:orgId/projects/:projectId/api-keys')
  @UseGuards(JwtAuthGuard, OrgRolesGuard)
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  createInProject(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Body() dto: CreateApiKeyDto,
  ) {
    return this.apiKeysService.createForProject(
      user.userId,
      orgId,
      projectId,
      dto,
    );
  }

  @Get('v1/organizations/:orgId/projects/:projectId/api-keys')
  @UseGuards(JwtAuthGuard, OrgRolesGuard)
  listInProject(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.apiKeysService.listForProject(user.userId, orgId, projectId);
  }

  @Get('v1/organizations/:orgId/projects/:projectId/api-keys/:id')
  @UseGuards(JwtAuthGuard, OrgRolesGuard)
  getInProject(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ) {
    return this.apiKeysService.getInProject(user.userId, orgId, projectId, id);
  }

  @Patch('v1/organizations/:orgId/projects/:projectId/api-keys/:id')
  @UseGuards(JwtAuthGuard, OrgRolesGuard)
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  updateInProject(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() dto: UpdateApiKeyDto,
  ) {
    return this.apiKeysService.updateInProject(
      user.userId,
      orgId,
      projectId,
      id,
      dto,
    );
  }

  @Post('v1/organizations/:orgId/projects/:projectId/api-keys/:id/revoke')
  @UseGuards(JwtAuthGuard, OrgRolesGuard)
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  revokeInProject(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ) {
    return this.apiKeysService.revokeInProject(
      user.userId,
      orgId,
      projectId,
      id,
    );
  }

  @Post('v1/organizations/:orgId/projects/:projectId/api-keys/:id/rotate')
  @UseGuards(JwtAuthGuard, OrgRolesGuard)
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  rotateInProject(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ) {
    return this.apiKeysService.rotateInProject(
      user.userId,
      orgId,
      projectId,
      id,
    );
  }

  // Legacy flat routes (membership-aware) for transitional clients / e2e
  @Post('v1/api-keys')
  @UseGuards(JwtAuthGuard)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateApiKeyDto) {
    return this.apiKeysService.create(user.userId, dto);
  }

  @Get('v1/api-keys')
  @UseGuards(JwtAuthGuard)
  list(@CurrentUser() user: AuthUser) {
    return this.apiKeysService.list(user.userId);
  }

  @Get('v1/api-keys/:id')
  @UseGuards(JwtAuthGuard)
  getOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.apiKeysService.getOwned(user.userId, id);
  }

  @Patch('v1/api-keys/:id')
  @UseGuards(JwtAuthGuard)
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateApiKeyDto,
  ) {
    return this.apiKeysService.update(user.userId, id, dto);
  }

  @Post('v1/api-keys/:id/revoke')
  @UseGuards(JwtAuthGuard)
  revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.apiKeysService.revoke(user.userId, id);
  }

  @Post('v1/api-keys/:id/rotate')
  @UseGuards(JwtAuthGuard)
  rotate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.apiKeysService.rotate(user.userId, id);
  }
}
