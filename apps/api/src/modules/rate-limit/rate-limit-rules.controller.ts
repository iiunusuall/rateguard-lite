import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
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
import { RateLimitRulesService } from './rate-limit-rules.service';
import { CreateRateLimitRuleDto } from './dto/create-rate-limit-rule.dto';

@ApiTags('rate-limit-rules')
@Controller('v1/organizations/:orgId/projects/:projectId/rate-limit-rules')
@UseGuards(JwtAuthGuard, OrgRolesGuard)
export class RateLimitRulesController {
  constructor(private readonly rulesService: RateLimitRulesService) {}

  @Post()
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  create(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Body() dto: CreateRateLimitRuleDto,
  ) {
    return this.rulesService.create(orgId, projectId, user.userId, dto);
  }

  @Get()
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MEMBER)
  list(@Param('orgId') orgId: string, @Param('projectId') projectId: string) {
    return this.rulesService.list(orgId, projectId);
  }

  @Delete(':ruleId')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('ruleId') ruleId: string,
  ) {
    return this.rulesService.remove(orgId, projectId, ruleId, user.userId);
  }
}
