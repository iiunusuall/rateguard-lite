import { Module } from '@nestjs/common';
import {
  InvitationsController,
  OrganizationsController,
} from './organizations.controller';
import { OrganizationsService } from './organizations.service';
import { InvitationsService } from './invitations.service';
import { OrgRolesGuard } from '../../common/guards/org-roles.guard';

@Module({
  controllers: [OrganizationsController, InvitationsController],
  providers: [OrganizationsService, InvitationsService, OrgRolesGuard],
  exports: [OrganizationsService, InvitationsService, OrgRolesGuard],
})
export class OrganizationsModule {}
