'use client';

import Link from 'next/link';
import { FormEvent, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { UseMutationResult } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AssignableMembershipRole,
  EmailDeliveryResultDto,
  OrganizationInvitationCreatedDto,
} from '@rateguard/shared';
import {
  createInvitation,
  getOrganization,
  getOrganizationEmailStatus,
  listInvitations,
  listMembers,
  removeMember,
  resendInvitation,
  revokeInvitation,
  updateMemberRole,
} from '@/features/organizations/api';
import { membershipRoleLabel } from '@/features/organizations/role-label';
import { OrgRouteBreadcrumb } from '@/components/layout/org-route-breadcrumb';
import {
  buildGmailComposeUrl,
  buildInvitationShareContent,
  buildMailtoUrl,
  canResendInvitation,
  canUseNativeShare,
  shareInvitationNative,
  type InviteShareLocale,
} from '@/features/organizations/invite-share';
import { fetchSession } from '@/features/auth/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { PageHeader } from '@/components/ui/page-header';
import { FieldHelp } from '@/components/help/field-help';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';
import type { Locale } from '@/i18n/config';

type CreatedInviteShare = {
  inviteUrl: string;
  email: string;
  role: AssignableMembershipRole;
  expiresAt: string;
  replaced: boolean;
  shareLocale: InviteShareLocale;
};

type InviteComposerProps = {
  createdInvite: CreatedInviteShare | null;
  copied: boolean;
  email: string;
  setEmail: Dispatch<SetStateAction<string>>;
  role: AssignableMembershipRole;
  setRole: Dispatch<SetStateAction<AssignableMembershipRole>>;
  emailLocale: Locale;
  setEmailLocale: Dispatch<SetStateAction<Locale>>;
  isOwner: boolean;
  smtpConfigured: boolean;
  inviteMutation: UseMutationResult<
    OrganizationInvitationCreatedDto,
    Error,
    boolean,
    unknown
  >;
  nativeShareSupported: boolean;
  onInvite: (e: FormEvent, sendEmail: boolean) => void;
  openGmail: () => void;
  openEmailApp: () => void;
  copyLink: (inviteUrl?: string) => Promise<void>;
  shareInvite: () => Promise<void>;
  onClose: () => void;
  t: ReturnType<typeof useI18n>['t'];
  stacked?: boolean;
};

function InviteComposer({
  createdInvite,
  copied,
  email,
  setEmail,
  role,
  setRole,
  emailLocale,
  setEmailLocale,
  isOwner,
  smtpConfigured,
  inviteMutation,
  nativeShareSupported,
  onInvite,
  openGmail,
  openEmailApp,
  copyLink,
  shareInvite,
  onClose,
  t,
  stacked,
}: InviteComposerProps) {
  if (createdInvite) {
    return (
      <div className="space-y-3">
        {createdInvite.replaced ? (
          <p className="rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning">
            {t('members.linkReplaced')}
          </p>
        ) : null}
        <p className="break-all rounded-lg border border-border bg-surface-muted p-3 font-mono text-xs ltr-isolate">
          {createdInvite.inviteUrl}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={openGmail}>
            {t('members.openGmail')}
          </Button>
          <Button size="sm" variant="secondary" onClick={openEmailApp}>
            {t('members.openEmailApp')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => copyLink()}>
            {copied ? t('members.copied') : t('members.copyLink')}
          </Button>
          {nativeShareSupported ? (
            <Button size="sm" variant="secondary" onClick={shareInvite}>
              {t('members.shareInvite')}
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onClick={onClose}>
            {t('members.close')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className={stacked ? 'grid gap-4' : 'grid gap-4 md:grid-cols-2'}
      onSubmit={(e) => onInvite(e, false)}
    >
      <div className="space-y-2">
        <Label htmlFor={stacked ? 'inviteEmailSide' : 'inviteEmail'}>
          {t('members.email')}
        </Label>
        <Input
          id={stacked ? 'inviteEmailSide' : 'inviteEmail'}
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="ltr-isolate"
        />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={stacked ? 'inviteRoleSide' : 'inviteRole'}>
            {t('members.role')}
          </Label>
          <FieldHelp articleHref="/learn/features/members-invites" />
        </div>
        <select
          id={stacked ? 'inviteRoleSide' : 'inviteRole'}
          className="flex h-10 w-full rounded-lg border border-border-strong bg-surface px-3 text-sm"
          value={role}
          onChange={(e) => setRole(e.target.value as AssignableMembershipRole)}
        >
          <option value="MEMBER">{t('members.roleMember')}</option>
          {isOwner ? (
            <option value="ADMIN">{t('members.roleAdmin')}</option>
          ) : null}
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor={stacked ? 'inviteLocaleSide' : 'inviteLocale'}>
          {t('members.emailLanguage')}
        </Label>
        <select
          id={stacked ? 'inviteLocaleSide' : 'inviteLocale'}
          className="flex h-10 w-full rounded-lg border border-border-strong bg-surface px-3 text-sm"
          value={emailLocale}
          onChange={(e) => setEmailLocale(e.target.value as Locale)}
        >
          <option value="en">{t('members.emailLangEn')}</option>
          <option value="fa">{t('members.emailLangFa')}</option>
        </select>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        {smtpConfigured ? (
          <Button
            type="button"
            disabled={inviteMutation.isPending}
            onClick={(e) => onInvite(e as unknown as FormEvent, true)}
          >
            {inviteMutation.isPending
              ? t('members.sendingEmail')
              : t('members.sendInviteEmail')}
          </Button>
        ) : null}
        <Button
          type="submit"
          variant={smtpConfigured ? 'secondary' : 'default'}
          disabled={inviteMutation.isPending}
        >
          {inviteMutation.isPending
            ? t('members.inviting')
            : t('members.sendInvite')}
        </Button>
        {!stacked ? (
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export default function OrganizationMembersPage() {
  const params = useParams<{ orgId: string }>();
  const orgId = params.orgId;
  const queryClient = useQueryClient();
  const { t, formatDate, locale } = useI18n();

  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AssignableMembershipRole>('MEMBER');
  const [emailLocale, setEmailLocale] = useState<Locale>(locale);
  const [createdInvite, setCreatedInvite] = useState<CreatedInviteShare | null>(
    null,
  );
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<{
    id: string;
    email: string;
  } | null>(null);
  const removeLock = useRef(false);
  const revokeLock = useRef(false);
  const [confirmResendId, setConfirmResendId] = useState<string | null>(null);

  const sessionQuery = useQuery({ queryKey: ['session'], queryFn: fetchSession });
  const orgQuery = useQuery({
    queryKey: ['organization', orgId],
    queryFn: () => getOrganization(orgId),
  });
  const membersQuery = useQuery({
    queryKey: ['members', orgId],
    queryFn: () => listMembers(orgId),
  });
  const canManage =
    orgQuery.data?.role === 'OWNER' || orgQuery.data?.role === 'ADMIN';
  const isOwner = orgQuery.data?.role === 'OWNER';

  const invitationsQuery = useQuery({
    queryKey: ['invitations', orgId],
    queryFn: () => listInvitations(orgId),
    enabled: canManage,
  });
  const emailStatusQuery = useQuery({
    queryKey: ['email-status', orgId],
    queryFn: () => getOrganizationEmailStatus(orgId),
    enabled: canManage,
  });

  const smtpConfigured = emailStatusQuery.data?.configured === true;
  const nativeShareSupported = canUseNativeShare();

  function deliveryMessage(
    delivery: EmailDeliveryResultDto,
    replaced: boolean,
  ): string {
    if (delivery.status === 'sent') {
      return replaced ? t('members.resent') : t('members.inviteEmailSent');
    }
    if (replaced) {
      if (delivery.status === 'failed') return t('members.resentFailed');
      return t('members.linkReplaced');
    }
    if (delivery.status === 'failed') return t('members.inviteEmailFailed');
    if (delivery.status === 'not_configured') {
      return t('members.inviteEmailNotConfigured');
    }
    return t('members.inviteCreated');
  }

  function rememberCreatedInvite(
    data: OrganizationInvitationCreatedDto,
    replaced: boolean,
    shareLocale: InviteShareLocale,
  ) {
    setCreatedInvite({
      inviteUrl: data.inviteUrl,
      email: data.email,
      role: data.role,
      expiresAt: data.expiresAt,
      replaced,
      shareLocale,
    });
    setInviteOpen(true);
    setCopied(false);
    setMessage(deliveryMessage(data.emailDelivery, replaced));
    setError(null);
  }

  const inviteMutation = useMutation({
    mutationFn: (sendEmail: boolean) =>
      createInvitation(orgId, {
        email,
        role,
        sendEmail,
        locale: emailLocale,
      }),
    onSuccess: async (data) => {
      rememberCreatedInvite(data, false, emailLocale);
      setEmail('');
      setRole('MEMBER');
      await queryClient.invalidateQueries({ queryKey: ['invitations', orgId] });
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('members.actionFailed')),
  });

  const resendMutation = useMutation({
    mutationFn: (id: string) =>
      resendInvitation(orgId, id, { locale: emailLocale }),
    onSuccess: async (data) => {
      setConfirmResendId(null);
      rememberCreatedInvite(data, true, emailLocale);
      await queryClient.invalidateQueries({ queryKey: ['invitations', orgId] });
    },
    onError: (err) => {
      setConfirmResendId(null);
      setError(err instanceof ApiError ? err.message : t('members.actionFailed'));
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) => revokeInvitation(orgId, id),
    onSuccess: async () => {
      setRevokeTarget(null);
      setMessage(t('members.revoked'));
      await queryClient.invalidateQueries({ queryKey: ['invitations', orgId] });
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('members.actionFailed')),
    onSettled: () => {
      revokeLock.current = false;
    },
  });

  const roleMutation = useMutation({
    mutationFn: (input: { id: string; role: AssignableMembershipRole }) =>
      updateMemberRole(orgId, input.id, input.role),
    onSuccess: async () => {
      setMessage(t('members.roleUpdated'));
      await queryClient.invalidateQueries({ queryKey: ['members', orgId] });
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('members.actionFailed')),
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => removeMember(orgId, id),
    onSuccess: async () => {
      setConfirmRemoveId(null);
      setMessage(t('members.removed'));
      await queryClient.invalidateQueries({ queryKey: ['members', orgId] });
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('members.actionFailed')),
    onSettled: () => {
      removeLock.current = false;
    },
  });

  const currentUserId = sessionQuery.data?.user.id;
  const inviterLabel =
    sessionQuery.data?.user.name?.trim() ||
    sessionQuery.data?.user.email ||
    null;

  function sharePayloadFor(invite: CreatedInviteShare) {
    return buildInvitationShareContent({
      to: invite.email,
      inviteUrl: invite.inviteUrl,
      organizationName: orgQuery.data?.name ?? 'RateGuard Lite',
      roleLabel: membershipRoleLabel(invite.role, t),
      expiresAtLabel: formatDate(invite.expiresAt),
      inviterLabel,
      locale: invite.shareLocale,
    });
  }

  function onInvite(e: FormEvent, sendEmail: boolean) {
    e.preventDefault();
    inviteMutation.mutate(sendEmail);
  }

  async function copyLink(inviteUrl = createdInvite?.inviteUrl) {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setMessage(t('members.copied'));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(t('members.actionFailed'));
    }
  }

  function openGmail() {
    if (!createdInvite) return;
    const content = sharePayloadFor(createdInvite);
    const url = buildGmailComposeUrl({
      to: createdInvite.email,
      subject: content.subject,
      body: content.body,
    });
    // Prefer a user-gesture <a> click. Avoid relying on window.open return
    // value: with noopener it is null even when the tab opens successfully.
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.referrerPolicy = 'no-referrer';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setMessage(t('members.gmailDraftOpened'));
  }

  function openEmailApp() {
    if (!createdInvite) return;
    const content = sharePayloadFor(createdInvite);
    const mailto = buildMailtoUrl({
      to: createdInvite.email,
      subject: content.subject,
      body: content.body,
    });
    window.location.href = mailto;
    setMessage(t('members.nativeEmailOpened'));
  }

  async function shareInvite() {
    if (!createdInvite) return;
    const content = sharePayloadFor(createdInvite);
    const result = await shareInvitationNative({
      title: content.subject,
      text: content.body,
      url: createdInvite.inviteUrl,
    });
    if (result === 'shared') {
      setMessage(t('members.shareCompleted'));
      return;
    }
    if (result === 'cancelled') {
      setMessage(t('members.shareCancelled'));
      return;
    }
    await copyLink(createdInvite.inviteUrl);
    setMessage(
      result === 'unavailable'
        ? t('members.shareUnavailableCopied')
        : t('members.shareFailedCopied'),
    );
  }

  if (orgQuery.isLoading) {
    return <p className="text-muted">{t('organization.loading')}</p>;
  }
  if (orgQuery.isError || !orgQuery.data) {
    return <p className="text-danger">{t('organization.unavailable')}</p>;
  }

  return (
    <div className="rg-page">
      <PageHeader
        title={t('members.title')}
        description={`${orgQuery.data.name} — ${t('members.subtitle')}`}
        helpArticleId="feat-members"
        breadcrumb={
          <OrgRouteBreadcrumb
            orgId={orgId}
            orgName={orgQuery.data.name}
            section={t('members.title')}
          />
        }
      />

      {canManage ? (
        <p
          className={`rounded-lg border px-3 py-2 text-sm ${
            smtpConfigured
              ? 'border-success/40 bg-success-soft text-success'
              : 'border-info/40 bg-info-soft text-info'
          }`}
        >
          {smtpConfigured ? t('members.smtpReady') : t('members.smtpMissing')}
        </p>
      ) : null}

      {message ? (
        <p className="rounded-lg border border-success/40 bg-success-soft px-3 py-2 text-sm text-success">
          {message}
        </p>
      ) : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}

      <div className="flex flex-wrap gap-2">
        {canManage ? (
          <Button
            size="sm"
            className="lg:hidden"
            onClick={() => {
              setInviteOpen(true);
              setCreatedInvite(null);
              setCopied(false);
              setEmailLocale(locale);
              setConfirmResendId(null);
            }}
          >
            {t('members.invite')}
          </Button>
        ) : null}
        {(isOwner || orgQuery.data.role === 'ADMIN') && (
          <Link href={`/organizations/${orgId}/audit`}>
            <Button size="sm" variant="secondary">
              {t('organization.viewAudit')}
            </Button>
          </Link>
        )}
      </div>

      {inviteOpen && canManage ? (
        <Card className="lg:hidden">
          <CardHeader>
            <CardTitle>{t('members.inviteTitle')}</CardTitle>
            <CardDescription>{t('members.inviteDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <InviteComposer
              createdInvite={createdInvite}
              copied={copied}
              email={email}
              setEmail={setEmail}
              role={role}
              setRole={setRole}
              emailLocale={emailLocale}
              setEmailLocale={setEmailLocale}
              isOwner={isOwner}
              smtpConfigured={smtpConfigured}
              inviteMutation={inviteMutation}
              nativeShareSupported={nativeShareSupported}
              onInvite={onInvite}
              openGmail={openGmail}
              openEmailApp={openEmailApp}
              copyLink={copyLink}
              shareInvite={shareInvite}
              onClose={() => {
                setInviteOpen(false);
                setCreatedInvite(null);
              }}
              t={t}
            />
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(280px,22rem)]">
        <div className="min-w-0 space-y-6">
          <div className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-semibold text-foreground">
                {t('members.title')}
              </h2>
            </div>
            <div className="p-4">
              {membersQuery.isLoading ? (
                <p className="text-sm text-muted">{t('members.loading')}</p>
              ) : null}
              {membersQuery.isError ? (
                <p className="text-sm text-danger">{t('members.loadFailed')}</p>
              ) : null}
              {(membersQuery.data?.length ?? 0) === 0 &&
              !membersQuery.isLoading ? (
                <p className="text-sm text-muted">{t('members.empty')}</p>
              ) : null}
              {(membersQuery.data?.length ?? 0) > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="h-9 text-xs">
                        {t('members.email')}
                      </TableHead>
                      <TableHead className="h-9 text-xs">
                        {t('members.role')}
                      </TableHead>
                      <TableHead className="h-9 text-end text-xs">
                        {' '}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {membersQuery.data?.map((member) => {
                      const isYou = member.userId === currentUserId;
                      const canEdit =
                        canManage &&
                        member.role !== 'OWNER' &&
                        (isOwner || member.role === 'MEMBER');
                      return (
                        <TableRow key={member.id}>
                          <TableCell className="py-2">
                            <p className="text-sm font-medium text-foreground">
                              <span className="ltr-isolate">{member.email}</span>
                              {isYou ? (
                                <span className="ms-2 text-xs font-normal text-primary">
                                  ({t('members.you')})
                                </span>
                              ) : null}
                            </p>
                            {member.name ? (
                              <p className="text-xs text-muted">{member.name}</p>
                            ) : null}
                          </TableCell>
                          <TableCell className="py-2 text-sm text-muted">
                            {membershipRoleLabel(member.role, t)}
                          </TableCell>
                          <TableCell className="py-2 text-end">
                            {canEdit ? (
                              <div className="flex flex-wrap items-center justify-end gap-2">
                                {isOwner && member.role !== 'OWNER' ? (
                                  <select
                                    aria-label={t('members.changeRole')}
                                    className="h-8 rounded-lg border border-border-strong bg-surface px-2 text-xs"
                                    value={
                                      member.role === 'ADMIN' ? 'ADMIN' : 'MEMBER'
                                    }
                                    onChange={(e) =>
                                      roleMutation.mutate({
                                        id: member.id,
                                        role: e.target
                                          .value as AssignableMembershipRole,
                                      })
                                    }
                                  >
                                    <option value="MEMBER">
                                      {t('members.roleMember')}
                                    </option>
                                    <option value="ADMIN">
                                      {t('members.roleAdmin')}
                                    </option>
                                  </select>
                                ) : null}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={removeMutation.isPending}
                                  onClick={() => {
                                    setError(null);
                                    setConfirmRemoveId(member.id);
                                  }}
                                >
                                  {t('members.remove')}
                                </Button>
                              </div>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              ) : null}
            </div>
          </div>

          {canManage ? (
            <div className="overflow-hidden rounded-xl border border-border bg-surface">
              <div className="border-b border-border px-4 py-3">
                <h2 className="text-sm font-semibold text-foreground">
                  {t('members.pendingTitle')}
                </h2>
              </div>
              <div className="space-y-3 p-4">
                {invitationsQuery.isLoading ? (
                  <p className="text-sm text-muted">{t('common.loading')}</p>
                ) : null}
                {(invitationsQuery.data?.length ?? 0) === 0 &&
                !invitationsQuery.isLoading ? (
                  <p className="text-sm text-muted">{t('members.pendingEmpty')}</p>
                ) : null}
                {invitationsQuery.data?.map((invite) => {
                  const canResend = canResendInvitation({
                    actorIsOwner: isOwner,
                    invitationRole: invite.role,
                    expired: invite.expired,
                  });
                  return (
                    <div
                      key={invite.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm"
                    >
                      <div>
                        <p className="font-medium">
                          <span className="ltr-isolate">{invite.email}</span>
                          {' · '}
                          {membershipRoleLabel(invite.role, t)}
                        </p>
                        <p className="text-xs text-muted">
                          {invite.expired
                            ? t('members.expired')
                            : `${t('members.expires')}: ${formatDate(invite.expiresAt)}`}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {canResend ? (
                          confirmResendId === invite.id ? (
                            <div className="flex max-w-md flex-wrap items-center gap-2">
                              <span className="text-xs text-muted">
                                {t('members.confirmResend')}
                              </span>
                              <Button
                                size="sm"
                                disabled={resendMutation.isPending}
                                onClick={() => resendMutation.mutate(invite.id)}
                              >
                                {resendMutation.isPending
                                  ? t('members.resending')
                                  : t('members.confirmResendAction')}
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setConfirmResendId(null)}
                              >
                                {t('common.cancel')}
                              </Button>
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={resendMutation.isPending}
                              onClick={() => setConfirmResendId(invite.id)}
                            >
                              {t('members.resend')}
                            </Button>
                          )
                        ) : null}
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={revokeMutation.isPending}
                          onClick={() => {
                            setError(null);
                            setRevokeTarget({
                              id: invite.id,
                              email: invite.email,
                            });
                          }}
                        >
                          {t('members.revoke')}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        {canManage ? (
          <aside className="hidden lg:block">
            <div className="sticky top-4 rounded-xl border border-border bg-surface p-4">
              <div className="mb-4">
                <h2 className="text-sm font-semibold text-foreground">
                  {t('members.inviteTitle')}
                </h2>
                <p className="mt-1 text-xs text-muted">
                  {t('members.inviteDescription')}
                </p>
              </div>
              <InviteComposer
                createdInvite={createdInvite}
                copied={copied}
                email={email}
                setEmail={setEmail}
                role={role}
                setRole={setRole}
                emailLocale={emailLocale}
                setEmailLocale={setEmailLocale}
                isOwner={isOwner}
                smtpConfigured={smtpConfigured}
                inviteMutation={inviteMutation}
                nativeShareSupported={nativeShareSupported}
                onInvite={onInvite}
                openGmail={openGmail}
                openEmailApp={openEmailApp}
                copyLink={copyLink}
                shareInvite={shareInvite}
                onClose={() => setCreatedInvite(null)}
                t={t}
                stacked
              />
            </div>
          </aside>
        ) : null}
      </div>

      <Dialog
        open={confirmRemoveId !== null}
        onOpenChange={(open) => {
          if (!open && removeMutation.isPending) return;
          if (!open) setConfirmRemoveId(null);
        }}
        title={t('members.confirmRemoveTitle')}
        description={
          confirmRemoveId
            ? t('members.confirmRemove', {
                email:
                  membersQuery.data?.find((member) => member.id === confirmRemoveId)
                    ?.email ?? '',
              })
            : undefined
        }
        closeLabel={t('common.close')}
        backdropLabel={t('common.closeDialog')}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={removeMutation.isPending}
              onClick={() => {
                if (removeMutation.isPending) return;
                setConfirmRemoveId(null);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={removeMutation.isPending || !confirmRemoveId}
              onClick={() => {
                if (removeMutation.isPending || removeLock.current || !confirmRemoveId) {
                  return;
                }
                removeLock.current = true;
                removeMutation.mutate(confirmRemoveId);
              }}
            >
              {removeMutation.isPending
                ? t('members.removing')
                : t('common.confirm')}
            </Button>
          </>
        }
      >
        {error && confirmRemoveId ? (
          <p className="text-sm text-danger">{error}</p>
        ) : null}
      </Dialog>

      <Dialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open && revokeMutation.isPending) return;
          if (!open) setRevokeTarget(null);
        }}
        title={t('members.confirmRevokeTitle')}
        description={
          revokeTarget
            ? t('members.confirmRevoke', { email: revokeTarget.email })
            : undefined
        }
        closeLabel={t('common.close')}
        backdropLabel={t('common.closeDialog')}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={revokeMutation.isPending}
              onClick={() => {
                if (revokeMutation.isPending) return;
                setRevokeTarget(null);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={revokeMutation.isPending || !revokeTarget}
              onClick={() => {
                if (revokeMutation.isPending || revokeLock.current || !revokeTarget) {
                  return;
                }
                revokeLock.current = true;
                revokeMutation.mutate(revokeTarget.id);
              }}
            >
              {revokeMutation.isPending
                ? t('members.revoking')
                : t('common.confirm')}
            </Button>
          </>
        }
      >
        {error && revokeTarget ? (
          <p className="text-sm text-danger">{error}</p>
        ) : null}
      </Dialog>
    </div>
  );
}
