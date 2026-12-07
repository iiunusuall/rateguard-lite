import { describe, expect, it } from 'vitest';
import type { AssignableMembershipRole } from '@rateguard/shared';
import { canResendInvitation } from './invite-share';

/** Mirrors members-page invite role options given the actor's org role. */
function inviteRoleOptions(actorRole: string): AssignableMembershipRole[] {
  if (actorRole === 'OWNER') return ['ADMIN', 'MEMBER'];
  if (actorRole === 'ADMIN') return ['MEMBER'];
  return [];
}

/** Mirrors members-page canEdit: OWNER manages non-owners; ADMIN manages MEMBERs only. */
function canShowMemberAdminControls(input: {
  actorRole: string;
  targetRole: string;
}): boolean {
  const canManage = input.actorRole === 'OWNER' || input.actorRole === 'ADMIN';
  const isOwner = input.actorRole === 'OWNER';
  return (
    canManage &&
    input.targetRole !== 'OWNER' &&
    (isOwner || input.targetRole === 'MEMBER')
  );
}

function invitePrimaryAction(smtpConfigured: boolean): 'email' | 'share' {
  return smtpConfigured ? 'email' : 'share';
}

function deliveryBanner(
  status: 'sent' | 'failed' | 'not_configured' | 'skipped',
): 'success' | 'fallback' | 'created' {
  if (status === 'sent') return 'success';
  if (status === 'failed' || status === 'not_configured') return 'fallback';
  return 'created';
}

function postCreateActions(input: {
  smtpConfigured: boolean;
  nativeShareSupported: boolean;
}): Array<'gmail' | 'mailto' | 'copy' | 'share' | 'smtp'> {
  const actions: Array<'gmail' | 'mailto' | 'copy' | 'share' | 'smtp'> = [
    'gmail',
    'mailto',
    'copy',
  ];
  if (input.nativeShareSupported) actions.push('share');
  if (input.smtpConfigured) actions.unshift('smtp');
  return actions;
}

describe('members UI permission helpers', () => {
  it('limits invite roles by actor capability', () => {
    expect(inviteRoleOptions('OWNER')).toEqual(['ADMIN', 'MEMBER']);
    expect(inviteRoleOptions('ADMIN')).toEqual(['MEMBER']);
    expect(inviteRoleOptions('MEMBER')).toEqual([]);
  });

  it('hides unsafe role/remove controls', () => {
    expect(
      canShowMemberAdminControls({
        actorRole: 'OWNER',
        targetRole: 'MEMBER',
      }),
    ).toBe(true);
    expect(
      canShowMemberAdminControls({
        actorRole: 'OWNER',
        targetRole: 'ADMIN',
      }),
    ).toBe(true);
    expect(
      canShowMemberAdminControls({
        actorRole: 'ADMIN',
        targetRole: 'OWNER',
      }),
    ).toBe(false);
    expect(
      canShowMemberAdminControls({
        actorRole: 'ADMIN',
        targetRole: 'ADMIN',
      }),
    ).toBe(false);
    expect(
      canShowMemberAdminControls({
        actorRole: 'MEMBER',
        targetRole: 'MEMBER',
      }),
    ).toBe(false);
  });

  it('keeps SMTP as optional while defaulting to client-side share actions', () => {
    expect(invitePrimaryAction(true)).toBe('email');
    expect(invitePrimaryAction(false)).toBe('share');
    expect(
      postCreateActions({ smtpConfigured: false, nativeShareSupported: false }),
    ).toEqual(['gmail', 'mailto', 'copy']);
    expect(
      postCreateActions({ smtpConfigured: true, nativeShareSupported: true }),
    ).toEqual(['smtp', 'gmail', 'mailto', 'copy', 'share']);
  });

  it('maps delivery status to UI messaging mode', () => {
    expect(deliveryBanner('sent')).toBe('success');
    expect(deliveryBanner('failed')).toBe('fallback');
    expect(deliveryBanner('not_configured')).toBe('fallback');
    expect(deliveryBanner('skipped')).toBe('created');
  });

  it('allows resend/share refresh without SMTP configuration', () => {
    expect(
      canResendInvitation({
        actorIsOwner: true,
        invitationRole: 'MEMBER',
        expired: false,
      }),
    ).toBe(true);
    expect(
      canResendInvitation({
        actorIsOwner: false,
        invitationRole: 'MEMBER',
        expired: false,
      }),
    ).toBe(true);
  });
});
