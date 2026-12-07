'use client';

import Link from 'next/link';
import { FormEvent, useMemo, useState } from 'react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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

  const roleLabel = useMemo(
    () => ({
      OWNER: t('members.roleOwner'),
      ADMIN: t('members.roleAdmin'),
      MEMBER: t('members.roleMember'),
      BILLING: t('members.roleBilling'),
    }),
    [t],
  );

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
      setMessage(t('members.revoked'));
      await queryClient.invalidateQueries({ queryKey: ['invitations', orgId] });
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('members.actionFailed')),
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
      roleLabel: roleLabel[invite.role] ?? invite.role,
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
    return <p className="text-slate-500">{t('organization.loading')}</p>;
  }
  if (orgQuery.isError || !orgQuery.data) {
    return <p className="text-red-700">{t('organization.unavailable')}</p>;
  }

  return (
    <div className="rg-page">
      <div>
        <p className="text-sm text-slate-500">
          <Link href={`/organizations/${orgId}`} className="hover:underline">
            {t('members.backToOrg')}
          </Link>
        </p>
        <h1 className="rg-page-title mt-1">{t('members.title')}</h1>
        <p className="rg-page-subtitle">
          {orgQuery.data.name} — {t('members.subtitle')}
        </p>
      </div>

      {canManage ? (
        <p
          className={`rounded-lg border px-3 py-2 text-sm ${
            smtpConfigured
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-sky-200 bg-sky-50 text-sky-950'
          }`}
        >
          {smtpConfigured ? t('members.smtpReady') : t('members.smtpMissing')}
        </p>
      ) : null}

      {message ? (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {message}
        </p>
      ) : null}
      {error ? <p className="text-sm text-red-700">{error}</p> : null}

      <div className="flex flex-wrap gap-2">
        {canManage ? (
          <Button
            size="sm"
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
        <Card>
          <CardHeader>
            <CardTitle>{t('members.inviteTitle')}</CardTitle>
            <CardDescription>{t('members.inviteDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {createdInvite ? (
              <div className="space-y-3">
                {createdInvite.replaced ? (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                    {t('members.linkReplaced')}
                  </p>
                ) : null}
                <p className="break-all rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs ltr-isolate">
                  {createdInvite.inviteUrl}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={openGmail}>
                    {t('members.openGmail')}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={openEmailApp}>
                    {t('members.openEmailApp')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => copyLink()}
                  >
                    {copied ? t('members.copied') : t('members.copyLink')}
                  </Button>
                  {nativeShareSupported ? (
                    <Button size="sm" variant="secondary" onClick={shareInvite}>
                      {t('members.shareInvite')}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setInviteOpen(false);
                      setCreatedInvite(null);
                    }}
                  >
                    {t('members.close')}
                  </Button>
                </div>
              </div>
            ) : (
              <form
                className="grid gap-4 md:grid-cols-2"
                onSubmit={(e) => onInvite(e, false)}
              >
                <div className="space-y-2">
                  <Label htmlFor="inviteEmail">{t('members.email')}</Label>
                  <Input
                    id="inviteEmail"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="ltr-isolate"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="inviteRole">{t('members.role')}</Label>
                  <select
                    id="inviteRole"
                    className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    value={role}
                    onChange={(e) =>
                      setRole(e.target.value as AssignableMembershipRole)
                    }
                  >
                    <option value="MEMBER">{t('members.roleMember')}</option>
                    {isOwner ? (
                      <option value="ADMIN">{t('members.roleAdmin')}</option>
                    ) : null}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="inviteLocale">{t('members.emailLanguage')}</Label>
                  <select
                    id="inviteLocale"
                    className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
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
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setInviteOpen(false)}
                  >
                    {t('common.cancel')}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('members.title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {membersQuery.isLoading ? (
            <p className="text-slate-500">{t('members.loading')}</p>
          ) : null}
          {membersQuery.isError ? (
            <p className="text-red-700">{t('members.loadFailed')}</p>
          ) : null}
          {(membersQuery.data?.length ?? 0) === 0 && !membersQuery.isLoading ? (
            <p className="text-sm text-slate-500">{t('members.empty')}</p>
          ) : null}
          {membersQuery.data?.map((member) => {
            const isYou = member.userId === currentUserId;
            const canEdit =
              canManage &&
              member.role !== 'OWNER' &&
              (isOwner || member.role === 'MEMBER');
            return (
              <div
                key={member.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-3"
              >
                <div>
                  <p className="font-medium text-slate-900">
                    <span className="ltr-isolate">{member.email}</span>
                    {isYou ? (
                      <span className="ms-2 text-xs text-teal-800">
                        ({t('members.you')})
                      </span>
                    ) : null}
                  </p>
                  <p className="text-xs text-slate-500">
                    {member.name ? `${member.name} · ` : ''}
                    {roleLabel[member.role] ?? member.role}
                  </p>
                </div>
                {canEdit ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {isOwner && member.role !== 'OWNER' ? (
                      <select
                        aria-label={t('members.changeRole')}
                        className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs"
                        value={member.role === 'ADMIN' ? 'ADMIN' : 'MEMBER'}
                        onChange={(e) =>
                          roleMutation.mutate({
                            id: member.id,
                            role: e.target.value as AssignableMembershipRole,
                          })
                        }
                      >
                        <option value="MEMBER">{t('members.roleMember')}</option>
                        <option value="ADMIN">{t('members.roleAdmin')}</option>
                      </select>
                    ) : null}
                    {confirmRemoveId === member.id ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-slate-600">
                          {t('members.confirmRemove', { email: member.email })}
                        </span>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={removeMutation.isPending}
                          onClick={() => removeMutation.mutate(member.id)}
                        >
                          {removeMutation.isPending
                            ? t('members.removing')
                            : t('members.remove')}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setConfirmRemoveId(null)}
                        >
                          {t('common.cancel')}
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirmRemoveId(member.id)}
                      >
                        {t('members.remove')}
                      </Button>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('members.pendingTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {invitationsQuery.isLoading ? (
              <p className="text-slate-500">{t('common.loading')}</p>
            ) : null}
            {(invitationsQuery.data?.length ?? 0) === 0 &&
            !invitationsQuery.isLoading ? (
              <p className="text-sm text-slate-500">{t('members.pendingEmpty')}</p>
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
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-3 text-sm"
                >
                  <div>
                    <p className="font-medium">
                      <span className="ltr-isolate">{invite.email}</span>
                      {' · '}
                      {roleLabel[invite.role] ?? invite.role}
                    </p>
                    <p className="text-xs text-slate-500">
                      {invite.expired
                        ? t('members.expired')
                        : `${t('members.expires')}: ${formatDate(invite.expiresAt)}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {canResend ? (
                      confirmResendId === invite.id ? (
                        <div className="flex max-w-md flex-wrap items-center gap-2">
                          <span className="text-xs text-slate-600">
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
                      onClick={() => revokeMutation.mutate(invite.id)}
                    >
                      {revokeMutation.isPending
                        ? t('members.revoking')
                        : t('members.revoke')}
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
