import type { InvitationEmailPayload, MailLocale } from './mail.types';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatExpires(date: Date, locale: MailLocale): string {
  try {
    return new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

type Copy = {
  subject: (org: string) => string;
  greeting: string;
  intro: (org: string) => string;
  roleLabel: string;
  invitedAs: string;
  invitedBy: string;
  expires: string;
  cta: string;
  fallback: string;
  footer: string;
};

const COPY: Record<MailLocale, Copy> = {
  en: {
    subject: (org) => `Invitation to join ${org} on RateGuard Lite`,
    greeting: 'Hello,',
    intro: (org) =>
      `You have been invited to join the organization “${org}” on RateGuard Lite.`,
    roleLabel: 'Role',
    invitedAs: 'Invited email',
    invitedBy: 'Invited by',
    expires: 'This invitation expires on',
    cta: 'Accept invitation',
    fallback:
      'If the button does not work, copy and paste this link into your browser:',
    footer:
      'If you were not expecting this invitation, you can ignore this email.',
  },
  fa: {
    subject: (org) => `دعوت به پیوستن به «${org}» در RateGuard Lite`,
    greeting: 'سلام،',
    intro: (org) =>
      `شما برای پیوستن به سازمان «${org}» در RateGuard Lite دعوت شده‌اید.`,
    roleLabel: 'نقش',
    invitedAs: 'ایمیل دعوت‌شده',
    invitedBy: 'دعوت‌کننده',
    expires: 'این دعوت در تاریخ زیر منقضی می‌شود',
    cta: 'پذیرش دعوت',
    fallback:
      'اگر دکمه کار نمی‌کند، این پیوند را در مرورگر خود باز کنید:',
    footer: 'اگر این دعوت برای شما نبود، می‌توانید این پیام را نادیده بگیرید.',
  },
};

export function buildInvitationEmail(payload: InvitationEmailPayload): {
  subject: string;
  text: string;
  html: string;
} {
  const locale = payload.locale === 'fa' ? 'fa' : 'en';
  const copy = COPY[locale];
  const dir = locale === 'fa' ? 'rtl' : 'ltr';
  const align = locale === 'fa' ? 'right' : 'left';
  const org = payload.organizationName;
  const expires = formatExpires(payload.expiresAt, locale);
  const inviter =
    payload.inviterName?.trim() ||
    payload.inviterEmail?.trim() ||
    null;

  const subject = copy.subject(org);
  const textLines = [
    copy.greeting,
    '',
    copy.intro(org),
    `${copy.invitedAs}: ${payload.to}`,
    `${copy.roleLabel}: ${payload.role}`,
    inviter ? `${copy.invitedBy}: ${inviter}` : null,
    `${copy.expires}: ${expires}`,
    '',
    `${copy.cta}: ${payload.inviteUrl}`,
    '',
    copy.footer,
  ].filter((line): line is string => line !== null);

  const html = `<!DOCTYPE html>
<html lang="${locale}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:Segoe UI,Tahoma,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:28px 24px;text-align:${align};direction:${dir};">
          <tr>
            <td>
              <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.16em;text-transform:uppercase;color:#0f766e;">RateGuard Lite</p>
              <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;">${escapeHtml(copy.cta)}</h1>
              <p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${escapeHtml(copy.greeting)}</p>
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;">${escapeHtml(copy.intro(org))}</p>
              <table role="presentation" width="100%" style="margin:0 0 20px;font-size:14px;line-height:1.6;">
                <tr><td style="padding:4px 0;color:#64748b;">${escapeHtml(copy.invitedAs)}</td><td style="padding:4px 0;direction:ltr;text-align:left;">${escapeHtml(payload.to)}</td></tr>
                <tr><td style="padding:4px 0;color:#64748b;">${escapeHtml(copy.roleLabel)}</td><td style="padding:4px 0;">${escapeHtml(payload.role)}</td></tr>
                ${
                  inviter
                    ? `<tr><td style="padding:4px 0;color:#64748b;">${escapeHtml(copy.invitedBy)}</td><td style="padding:4px 0;">${escapeHtml(inviter)}</td></tr>`
                    : ''
                }
                <tr><td style="padding:4px 0;color:#64748b;">${escapeHtml(copy.expires)}</td><td style="padding:4px 0;direction:ltr;text-align:left;">${escapeHtml(expires)}</td></tr>
              </table>
              <p style="margin:0 0 20px;">
                <a href="${escapeHtml(payload.inviteUrl)}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600;">${escapeHtml(copy.cta)}</a>
              </p>
              <p style="margin:0 0 8px;font-size:13px;color:#64748b;line-height:1.5;">${escapeHtml(copy.fallback)}</p>
              <p style="margin:0 0 20px;font-size:12px;line-height:1.5;word-break:break-all;direction:ltr;text-align:left;">
                <a href="${escapeHtml(payload.inviteUrl)}" style="color:#0f766e;">${escapeHtml(payload.inviteUrl)}</a>
              </p>
              <p style="margin:0;font-size:12px;color:#94a3b8;line-height:1.5;">${escapeHtml(copy.footer)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    subject,
    text: textLines.join('\n'),
    html,
  };
}

export { escapeHtml };
