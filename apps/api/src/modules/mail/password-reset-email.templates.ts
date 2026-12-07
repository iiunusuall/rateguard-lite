import type { MailLocale } from './mail.types';
import { escapeHtml } from './invitation-email.templates';

export type PasswordResetEmailPayload = {
  to: string;
  locale: MailLocale;
  name: string | null;
  expiresAt: Date;
  resetUrl: string;
};

type Copy = {
  subject: string;
  greeting: (name: string | null) => string;
  intro: string;
  expires: string;
  cta: string;
  fallback: string;
  footer: string;
};

const COPY: Record<MailLocale, Copy> = {
  en: {
    subject: 'Reset your RateGuard Lite password',
    greeting: (name) => (name?.trim() ? `Hello ${name.trim()},` : 'Hello,'),
    intro:
      'We received a request to reset the password for your RateGuard Lite account. Use the button below to choose a new password. If you did not request this, you can ignore this email.',
    expires: 'This reset link expires on',
    cta: 'Reset password',
    fallback:
      'If the button does not work, copy and paste this link into your browser:',
    footer:
      'For security, RateGuard Lite never includes your password in email.',
  },
  fa: {
    subject: 'بازنشانی رمز عبور RateGuard Lite',
    greeting: (name) =>
      name?.trim() ? `${name.trim()} عزیز، سلام` : 'سلام،',
    intro:
      'درخواستی برای بازنشانی رمز عبور حساب RateGuard Lite شما دریافت شد. با دکمه زیر می‌توانید رمز جدید انتخاب کنید. اگر این درخواست از سمت شما نبوده، این پیام را نادیده بگیرید.',
    expires: 'این پیوند در تاریخ زیر منقضی می‌شود',
    cta: 'بازنشانی رمز عبور',
    fallback:
      'اگر دکمه کار نمی‌کند، این پیوند را در مرورگر خود باز کنید:',
    footer:
      'برای امنیت، RateGuard Lite هرگز رمز عبور شما را در ایمیل قرار نمی‌دهد.',
  },
};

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

export function buildPasswordResetEmail(payload: PasswordResetEmailPayload): {
  subject: string;
  text: string;
  html: string;
} {
  const locale = payload.locale === 'fa' ? 'fa' : 'en';
  const copy = COPY[locale];
  const dir = locale === 'fa' ? 'rtl' : 'ltr';
  const align = locale === 'fa' ? 'right' : 'left';
  const expires = formatExpires(payload.expiresAt, locale);
  const greeting = copy.greeting(payload.name);

  const subject = copy.subject;
  const text = [
    greeting,
    '',
    copy.intro,
    `${copy.expires}: ${expires}`,
    '',
    `${copy.cta}: ${payload.resetUrl}`,
    '',
    copy.footer,
  ].join('\n');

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
              <p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${escapeHtml(greeting)}</p>
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;">${escapeHtml(copy.intro)}</p>
              <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#64748b;">${escapeHtml(copy.expires)}: <span style="direction:ltr;unicode-bidi:isolate;">${escapeHtml(expires)}</span></p>
              <p style="margin:0 0 20px;">
                <a href="${escapeHtml(payload.resetUrl)}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600;">${escapeHtml(copy.cta)}</a>
              </p>
              <p style="margin:0 0 8px;font-size:13px;color:#64748b;line-height:1.5;">${escapeHtml(copy.fallback)}</p>
              <p style="margin:0 0 20px;font-size:12px;line-height:1.5;word-break:break-all;direction:ltr;text-align:left;">
                <a href="${escapeHtml(payload.resetUrl)}" style="color:#0f766e;">${escapeHtml(payload.resetUrl)}</a>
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

  return { subject, text, html };
}
