export type MailLocale = 'en' | 'fa';

export type EmailDeliveryStatus =
  | 'sent'
  | 'failed'
  | 'not_configured'
  | 'skipped';

export type EmailDeliveryResult = {
  status: EmailDeliveryStatus;
  /** Safe machine-readable code for UI messaging. Never includes secrets. */
  code?: string;
};

export type InvitationEmailPayload = {
  to: string;
  locale: MailLocale;
  organizationName: string;
  role: string;
  inviterName: string | null;
  inviterEmail: string | null;
  expiresAt: Date;
  inviteUrl: string;
};

export type { PasswordResetEmailPayload } from './password-reset-email.templates';

export type SmtpRuntimeConfig = {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
};
