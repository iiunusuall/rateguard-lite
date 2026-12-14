import type {
  MembershipDto,
  OrganizationDto,
  OrganizationInvitationCreatedDto,
  OrganizationInvitationDto,
  OrganizationEmailStatusDto,
  InvitationPreviewDto,
  PaginatedAuditLogsDto,
  AssignableMembershipRole,
} from '@rateguard/shared';
import { apiFetch } from '@/lib/api';

export function listOrganizations() {
  return apiFetch<OrganizationDto[]>('/v1/organizations');
}

export function createOrganization(input: { name: string; slug?: string }) {
  return apiFetch<OrganizationDto>('/v1/organizations', {
    method: 'POST',
    body: input,
  });
}

export function getOrganization(orgId: string) {
  return apiFetch<OrganizationDto>(`/v1/organizations/${orgId}`);
}

export function updateOrganization(orgId: string, input: { name: string }) {
  return apiFetch<OrganizationDto>(`/v1/organizations/${orgId}`, {
    method: 'PATCH',
    body: input,
  });
}

export function listMembers(orgId: string) {
  return apiFetch<MembershipDto[]>(`/v1/organizations/${orgId}/members`);
}

export function addMember(
  orgId: string,
  input: { email: string; role?: AssignableMembershipRole },
) {
  return apiFetch<MembershipDto>(`/v1/organizations/${orgId}/members`, {
    method: 'POST',
    body: input,
  });
}

export function updateMemberRole(
  orgId: string,
  membershipId: string,
  role: AssignableMembershipRole,
) {
  return apiFetch<MembershipDto>(
    `/v1/organizations/${orgId}/members/${membershipId}`,
    {
      method: 'PATCH',
      body: { role },
    },
  );
}

export function removeMember(orgId: string, membershipId: string) {
  return apiFetch<{ success: boolean }>(
    `/v1/organizations/${orgId}/members/${membershipId}`,
    { method: 'DELETE' },
  );
}

export function getOrganizationEmailStatus(orgId: string) {
  return apiFetch<OrganizationEmailStatusDto>(
    `/v1/organizations/${orgId}/email-status`,
  );
}

export function createInvitation(
  orgId: string,
  input: {
    email: string;
    role: AssignableMembershipRole;
    sendEmail?: boolean;
    locale?: 'en' | 'fa';
  },
) {
  return apiFetch<OrganizationInvitationCreatedDto>(
    `/v1/organizations/${orgId}/invitations`,
    {
      method: 'POST',
      body: input,
    },
  );
}

export function listInvitations(orgId: string) {
  return apiFetch<OrganizationInvitationDto[]>(
    `/v1/organizations/${orgId}/invitations`,
  );
}

export function resendInvitation(
  orgId: string,
  invitationId: string,
  input: { locale?: 'en' | 'fa' } = {},
) {
  return apiFetch<OrganizationInvitationCreatedDto>(
    `/v1/organizations/${orgId}/invitations/${invitationId}/resend`,
    {
      method: 'POST',
      body: input,
    },
  );
}

export function revokeInvitation(orgId: string, invitationId: string) {
  return apiFetch<OrganizationInvitationDto>(
    `/v1/organizations/${orgId}/invitations/${invitationId}/revoke`,
    { method: 'POST' },
  );
}

export function previewInvitation(token: string) {
  return apiFetch<InvitationPreviewDto>(
    `/v1/invitations/preview?token=${encodeURIComponent(token)}`,
  );
}

export function acceptInvitation(token: string) {
  return apiFetch<{
    organizationId: string;
    organizationName: string;
    membership: MembershipDto;
  }>('/v1/invitations/accept', {
    method: 'POST',
    body: { token },
  });
}

export function listAuditLogs(
  orgId: string,
  params: {
    page?: number;
    pageSize?: number;
    action?: string;
    entityType?: string;
    from?: string;
    to?: string;
  } = {},
) {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  if (params.action) query.set('action', params.action);
  if (params.entityType) query.set('entityType', params.entityType);
  if (params.from) query.set('from', params.from);
  if (params.to) query.set('to', params.to);
  const qs = query.toString();
  return apiFetch<PaginatedAuditLogsDto>(
    `/v1/organizations/${orgId}/audit-logs${qs ? `?${qs}` : ''}`,
  );
}
