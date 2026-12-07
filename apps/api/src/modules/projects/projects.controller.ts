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
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgRolesGuard } from '../../common/guards/org-roles.guard';
import { RequireRoles } from '../../common/decorators/require-roles.decorator';
import {
  CurrentUser,
  type AuthUser,
} from '../../common/decorators/current-user.decorator';
import { ProjectsService } from './projects.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';

@ApiTags('projects')
@Controller('v1/organizations/:orgId/projects')
@UseGuards(JwtAuthGuard, OrgRolesGuard)
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Post()
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  create(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Body() dto: CreateProjectDto,
  ) {
    return this.projectsService.create(orgId, user.userId, dto);
  }

  @Get()
  list(@Param('orgId') orgId: string) {
    return this.projectsService.list(orgId);
  }

  @Get(':projectId')
  getOne(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.projectsService.get(orgId, projectId);
  }

  @Patch(':projectId')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  update(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Body() dto: UpdateProjectDto,
  ) {
    return this.projectsService.update(orgId, projectId, user.userId, dto);
  }
}
