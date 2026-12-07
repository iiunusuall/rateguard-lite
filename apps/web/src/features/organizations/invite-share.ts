export type InviteShareLocale = 'en' | 'fa';

export type InvitationSharePayload = {
  to: string;
  inviteUrl: string;
  organizationName: string;
  roleLabel: string;
  expiresAtLabel: string;
  inviterLabel?: string | null;
  locale: InviteShareLocale;
};

type ShareCopy = {
  subject: (org: string) => string;
  greeting: string;
  intro: (org: string) => string;
  invitedAs: string;
  roleLabel: string;
  invitedBy: string;
  expires: string;
  cta: string;
  footer: string;
};

const COPY: Record<InviteShareLocale, ShareCopy> = {
  en: {
    subject: (org) => `Invitation to join ${org} on RateGuard Lite`,
    greeting: 'Hello,',
    intro: (org) =>
      `You have been invited to join the organization "${org}" on RateGuard Lite.`,
    invitedAs: 'Invited email',
    roleLabel: 'Role',
    invitedBy: 'Invited by',
    expires: 'This invitation expires on',
    cta: 'Accept the invitation using this secure link',
    footer:
      'If you were not expecting this invitation, you can ignore this message.',
  },
  fa: {
    subject: (org) => `دعوت به پیوستن به «${org}» در RateGuard Lite`,
    greeting: 'سلام،',
    intro: (org) =>
      `شما برای پیوستن به سازمان «${org}» در RateGuard Lite دعوت شده‌اید.`,
    invitedAs: 'ایمیل دعوت‌شده',
    roleLabel: 'نقش',
    invitedBy: 'دعوت‌کننده',
    expires: 'این دعوت در تاریخ زیر منقضی می‌شود',
    cta: 'با این پیوند امن دعوت را بپذیرید',
    footer: 'اگر این دعوت برای شما نبود، می‌توانید این پیام را نادیده بگیرید.',
  },
};

/** Builds localized subject/body for client-side email compose and share. */
export function buildInvitationShareContent(payload: InvitationSharePayload): {
  subject: string;
  body: string;
} {
  const locale = payload.locale === 'fa' ? 'fa' : 'en';
  const copy = COPY[locale];
  const inviter = payload.inviterLabel?.trim() || null;
  const lines = [
    copy.greeting,
    '',
    copy.intro(payload.organizationName),
    `${copy.invitedAs}: ${payload.to}`,
    `${copy.roleLabel}: ${payload.roleLabel}`,
    inviter ? `${copy.invitedBy}: ${inviter}` : null,
    `${copy.expires}: ${payload.expiresAtLabel}`,
    '',
    `${copy.cta}:`,
    payload.inviteUrl,
    '',
    copy.footer,
  ].filter((line): line is string => line !== null);

  const body =
    locale === 'fa'
      ? `\u200F${lines.join('\n')}`
      : `\u200E${lines.join('\n')}`;

  return {
    subject: copy.subject(payload.organizationName),
    body,
  };
}

/** Gmail web compose URL — no OAuth; user reviews and sends in Gmail. */
export function buildGmailComposeUrl(input: {
  to: string;
  subject: string;
  body: string;
}): string {
  const params = new URLSearchParams({
    view: 'cm',
    fs: '1',
    to: input.to,
    su: input.subject,
    body: input.body,
  });
  return `https://mail.google.com/mail/?${params.toString()}`;
}

/** Native mail client URI. */
export function buildMailtoUrl(input: {
  to: string;
  subject: string;
  body: string;
}): string {
  const to = encodeURIComponent(input.to);
  const subject = encodeURIComponent(input.subject);
  const body = encodeURIComponent(input.body);
  return `mailto:${to}?subject=${subject}&body=${body}`;
}

export function canUseNativeShare(
  share: Pick<ShareData, 'title' | 'text' | 'url'> | undefined = undefined,
  shareFn: typeof navigator.share | undefined =
    typeof navigator !== 'undefined' ? navigator.share?.bind(navigator) : undefined,
  canShareFn: typeof navigator.canShare | undefined =
    typeof navigator !== 'undefined' ? navigator.canShare?.bind(navigator) : undefined,
): boolean {
  if (typeof shareFn !== 'function') return false;
  if (typeof canShareFn === 'function' && share) {
    try {
      return canShareFn(share);
    } catch {
      return false;
    }
  }
  return true;
}

export type NativeShareResult =
  | 'shared'
  | 'cancelled'
  | 'unavailable'
  | 'failed';

export async function shareInvitationNative(input: {
  title: string;
  text: string;
  url: string;
  shareFn?: (data: ShareData) => Promise<void>;
  canShareFn?: (data: ShareData) => boolean;
}): Promise<NativeShareResult> {
  const data: ShareData = {
    title: input.title,
    text: input.text,
    url: input.url,
  };
  const shareFn =
    input.shareFn ??
    (typeof navigator !== 'undefined' ? navigator.share?.bind(navigator) : undefined);
  const canShareFn =
    input.canShareFn ??
    (typeof navigator !== 'undefined'
      ? navigator.canShare?.bind(navigator)
      : undefined);

  if (!canUseNativeShare(data, shareFn, canShareFn) || !shareFn) {
    return 'unavailable';
  }

  try {
    await shareFn(data);
    return 'shared';
  } catch (error) {
    if (
      error instanceof DOMException &&
      (error.name === 'AbortError' || error.name === 'NotAllowedError')
    ) {
      return 'cancelled';
    }
    return 'failed';
  }
}

/** Whether pending-invite resend/share controls should show for this actor. */
export function canResendInvitation(input: {
  actorIsOwner: boolean;
  invitationRole: string;
  expired: boolean;
}): boolean {
  if (input.expired) return false;
  return input.actorIsOwner || input.invitationRole === 'MEMBER';
}
