import { describe, expect, it, vi } from 'vitest';
import {
  buildGmailComposeUrl,
  buildInvitationShareContent,
  buildMailtoUrl,
  canResendInvitation,
  canUseNativeShare,
  shareInvitationNative,
} from './invite-share';

const sample = {
  to: 'invitee@example.com',
  inviteUrl:
    'http://localhost:3001/invitations/accept?token=abc123secrettoken',
  organizationName: 'Acme Org',
  roleLabel: 'Member',
  expiresAtLabel: 'Dec 13, 2026, 11:52 AM',
  inviterLabel: 'Owner Person',
};

describe('invitation share helpers', () => {
  it('builds English share content with recipient, role, expiry, and URL', () => {
    const content = buildInvitationShareContent({ ...sample, locale: 'en' });
    expect(content.subject).toContain('Acme Org');
    expect(content.body).toContain('invitee@example.com');
    expect(content.body).toContain('Member');
    expect(content.body).toContain('Owner Person');
    expect(content.body).toContain(sample.expiresAtLabel);
    expect(content.body).toContain(sample.inviteUrl);
    expect(content.body.startsWith('\u200E')).toBe(true);
  });

  it('builds Persian RTL-marked share content', () => {
    const content = buildInvitationShareContent({
      ...sample,
      roleLabel: 'عضو',
      locale: 'fa',
    });
    expect(content.subject).toContain('Acme Org');
    expect(content.body).toContain('عضو');
    expect(content.body).toContain(sample.inviteUrl);
    expect(content.body.startsWith('\u200F')).toBe(true);
  });

  it('URL-encodes Gmail compose parameters', () => {
    const content = buildInvitationShareContent({ ...sample, locale: 'en' });
    const url = buildGmailComposeUrl({
      to: sample.to,
      subject: content.subject,
      body: content.body,
    });
    expect(url.startsWith('https://mail.google.com/mail/?')).toBe(true);
    const parsed = new URL(url);
    expect(parsed.searchParams.get('view')).toBe('cm');
    expect(parsed.searchParams.get('to')).toBe(sample.to);
    expect(parsed.searchParams.get('su')).toBe(content.subject);
    expect(parsed.searchParams.get('body')).toBe(content.body);
    expect(url).toContain(encodeURIComponent(sample.inviteUrl));
    expect(JSON.stringify({ url })).not.toMatch(/SMTP_|password|app.?password/i);
  });

  it('builds a correctly encoded mailto URI', () => {
    const content = buildInvitationShareContent({ ...sample, locale: 'en' });
    const mailto = buildMailtoUrl({
      to: sample.to,
      subject: content.subject,
      body: content.body,
    });
    expect(mailto.startsWith('mailto:')).toBe(true);
    expect(mailto).toContain(encodeURIComponent(sample.to));
    expect(mailto).toContain(`subject=${encodeURIComponent(content.subject)}`);
    expect(mailto).toContain(encodeURIComponent(sample.inviteUrl));
  });

  it('detects native share availability and falls back when missing', () => {
    expect(canUseNativeShare(undefined, undefined, undefined)).toBe(false);
    const share = vi.fn(async () => undefined);
    expect(
      canUseNativeShare(
        { title: 't', text: 'x', url: sample.inviteUrl },
        share,
        () => true,
      ),
    ).toBe(true);
    expect(
      canUseNativeShare(
        { title: 't', text: 'x', url: sample.inviteUrl },
        share,
        () => false,
      ),
    ).toBe(false);
  });

  it('reports cancelled and unavailable native share results', async () => {
    await expect(
      shareInvitationNative({
        title: 'Invite',
        text: 'Join',
        url: sample.inviteUrl,
        shareFn: undefined,
      }),
    ).resolves.toBe('unavailable');

    await expect(
      shareInvitationNative({
        title: 'Invite',
        text: 'Join',
        url: sample.inviteUrl,
        shareFn: async () => undefined,
        canShareFn: () => true,
      }),
    ).resolves.toBe('shared');

    await expect(
      shareInvitationNative({
        title: 'Invite',
        text: 'Join',
        url: sample.inviteUrl,
        shareFn: async () => {
          throw new DOMException('User cancelled', 'AbortError');
        },
        canShareFn: () => true,
      }),
    ).resolves.toBe('cancelled');
  });

  it('enforces resend permission rules without requiring SMTP', () => {
    expect(
      canResendInvitation({
        actorIsOwner: true,
        invitationRole: 'ADMIN',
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
    expect(
      canResendInvitation({
        actorIsOwner: false,
        invitationRole: 'ADMIN',
        expired: false,
      }),
    ).toBe(false);
    expect(
      canResendInvitation({
        actorIsOwner: true,
        invitationRole: 'MEMBER',
        expired: true,
      }),
    ).toBe(false);
  });
});
