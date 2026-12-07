import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { OrgRole } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgRolesGuard } from '../../common/guards/org-roles.guard';
import { RequireRoles } from '../../common/decorators/require-roles.decorator';
import {
  CurrentUser,
  type AuthUser,
} from '../../common/decorators/current-user.decorator';
import {
  CurrentMembership,
  type RequestMembership,
} from '../../common/decorators/current-membership.decorator';
import { OrganizationsService } from './organizations.service';
import { InvitationsService } from './invitations.service';
import { CreateOrganizationDto } from './dto/create-organization.dto';
import { UpdateOrganizationDto } from './dto/update-organization.dto';
import { AddMemberDto } from './dto/add-member.dto';
import { CreateInvitationDto } from './dto/create-invitation.dto';
import { ResendInvitationDto } from './dto/resend-invitation.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';
import { AcceptInvitationDto } from './dto/accept-invitation.dto';

@ApiTags('organizations')
@Controller('v1/organizations')
@UseGuards(JwtAuthGuard)
export class OrganizationsController {
  constructor(
    private readonly organizationsService: OrganizationsService,
    private readonly invitationsService: InvitationsService,
  ) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateOrganizationDto) {
    return this.organizationsService.create(user.userId, dto);
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.organizationsService.listForUser(user.userId);
  }

  @Get(':orgId')
  @UseGuards(OrgRolesGuard)
  getOne(@CurrentUser() user: AuthUser, @Param('orgId') orgId: string) {
    return this.organizationsService.getForMember(user.userId, orgId);
  }

  @Patch(':orgId')
  @UseGuards(OrgRolesGuard)
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  update(
    @CurrentUser() user: AuthUser,
    @Param('orgId') orgId: string,
    @Body() dto: UpdateOrganizationDto,
  ) {
    return this.organizationsService.update(orgId, user.userId, dto);
  }

  @Get(':orgId/members')
  @UseGuards(OrgRolesGuard)
  listMembers(@Param('orgId') orgId: string) {
    return this.organizationsService.listMembers(orgId);
  }

  @Post(':orgId/members')
  @UseGuards(OrgRolesGuard)
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  @ApiOperation({
    summary: 'Add an existing user by email (legacy direct add)',
    description:
      'Prefer invitations for new teammates. Direct add requires the user to already have an account.',
  })
  addMember(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() membership: RequestMembership,
    @Param('orgId') orgId: string,
    @Body() dto: AddMemberDto,
  ) {
    return this.organizationsService.addMember(
      orgId,
      user.userId,
      membership.role,
      dto,
    );
  }

  @Patch(':orgId/members/:membershipId')
  @UseGuards(OrgRolesGuard)
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  @ApiOperation({ summary: 'Change a member role (OWNER/ADMIN rules apply)' })
  updateMemberRole(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() membership: RequestMembership,
    @Param('orgId') orgId: string,
    @Param('membershipId') membershipId: string,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.organizationsService.updateMemberRole(
      orgId,
      membershipId,
      user.userId,
      membership.role,
      dto.role,
    );
  }

  @Delete(':orgId/members/:membershipId')
  @UseGuards(OrgRolesGuard)
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  @ApiOperation({ summary: 'Remove a member from the organization' })
  removeMember(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() membership: RequestMembership,
    @Param('orgId') orgId: string,
    @Param('membershipId') membershipId: string,
  ) {
    return this.organizationsService.removeMember(
      orgId,
      membershipId,
      user.userId,
      membership.role,
    );
  }

  @Get(':orgId/email-status')
  @UseGuards(OrgRolesGuard)
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  @ApiOperation({
    summary: 'Check whether invitation email delivery is configured',
    description:
      'Returns only non-sensitive status flags. Never exposes SMTP credentials or host details.',
  })
  emailStatus() {
    return this.invitationsService.getEmailStatus();
  }

  @Post(':orgId/invitations')
  @UseGuards(OrgRolesGuard)
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  @ApiOperation({
    summary: 'Create an organization invitation',
    description:
      'Returns a one-time raw token and invite URL. Optional SMTP delivery runs after persistence and never rolls back the invitation.',
  })
  createInvitation(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() membership: RequestMembership,
    @Param('orgId') orgId: string,
    @Body() dto: CreateInvitationDto,
  ) {
    return this.invitationsService.create(
      orgId,
      user.userId,
      membership.role,
      dto.email,
      dto.role,
      { sendEmail: dto.sendEmail, locale: dto.locale },
    );
  }

  @Get(':orgId/invitations')
  @UseGuards(OrgRolesGuard)
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  @ApiOperation({ summary: 'List pending invitations (no raw tokens)' })
  listInvitations(@Param('orgId') orgId: string) {
    return this.invitationsService.listPending(orgId);
  }

  @Post(':orgId/invitations/:invitationId/resend')
  @UseGuards(OrgRolesGuard)
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  @ApiOperation({
    summary: 'Resend a pending invitation email',
    description:
      'Rotates the invitation token atomically, refreshes expiry, and attempts SMTP delivery. Previous tokens become invalid.',
  })
  resendInvitation(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() membership: RequestMembership,
    @Param('orgId') orgId: string,
    @Param('invitationId') invitationId: string,
    @Body() dto: ResendInvitationDto,
  ) {
    return this.invitationsService.resend(
      orgId,
      invitationId,
      user.userId,
      membership.role,
      { locale: dto.locale },
    );
  }

  @Post(':orgId/invitations/:invitationId/revoke')
  @UseGuards(OrgRolesGuard)
  @RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
  @ApiOperation({ summary: 'Revoke a pending invitation' })
  revokeInvitation(
    @CurrentUser() user: AuthUser,
    @CurrentMembership() membership: RequestMembership,
    @Param('orgId') orgId: string,
    @Param('invitationId') invitationId: string,
  ) {
    return this.invitationsService.revoke(
      orgId,
      invitationId,
      user.userId,
      membership.role,
    );
  }
}

@ApiTags('invitations')
@Controller('v1/invitations')
@UseGuards(JwtAuthGuard)
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Get('preview')
  @ApiOperation({
    summary: 'Preview a pending invitation by raw token',
    description:
      'Requires authentication. Does not consume the invitation. Invalid tokens return a generic error.',
  })
  preview(@Query('token') token: string) {
    return this.invitationsService.preview(token ?? '');
  }

  @Post('accept')
  @ApiOperation({
    summary: 'Accept a pending invitation',
    description:
      'Authenticated user email must match the invitation email. Single-use and race-safe.',
  })
  accept(@CurrentUser() user: AuthUser, @Body() dto: AcceptInvitationDto) {
    return this.invitationsService.accept(dto.token, user.userId, user.email);
  }
}
