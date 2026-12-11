import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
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
import { WebhooksService } from './webhooks.service';
import { UpdateWebhookDto, UpsertWebhookDto } from './dto/upsert-webhook.dto';

@ApiTags('webhooks')
@Controller('v1/organizations/:orgId/projects/:projectId/webhooks')
@UseGuards(JwtAuthGuard, OrgRolesGuard)
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  @Get('deliveries')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  listDeliveries(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.webhooksService.listDeliveries(orgId, projectId);
  }

  @Get()
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  get(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.webhooksService.get(orgId, projectId);
  }

  @Put()
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  upsert(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Body() dto: UpsertWebhookDto,
  ) {
    return this.webhooksService.upsert(orgId, projectId, user.userId, dto);
  }

  @Patch()
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  update(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Body() dto: UpdateWebhookDto,
  ) {
    return this.webhooksService.update(orgId, projectId, user.userId, dto);
  }

  @Post('rotate-secret')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  rotateSecret(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.webhooksService.rotateSecret(orgId, projectId, user.userId);
  }

  @Post('test')
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  test(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.webhooksService.sendTest(orgId, projectId, user.userId);
  }

  @Delete()
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.webhooksService.remove(orgId, projectId, user.userId);
  }
}
