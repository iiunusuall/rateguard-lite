import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import { buildInvitationEmail } from './invitation-email.templates';
import { buildPasswordResetEmail } from './password-reset-email.templates';
import type {
  EmailDeliveryResult,
  InvitationEmailPayload,
  PasswordResetEmailPayload,
  SmtpRuntimeConfig,
} from './mail.types';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;
  private transporterKey: string | null = null;

  constructor(private readonly config: ConfigService) {}

  isConfigured(): boolean {
    return this.getSmtpConfig() !== null;
  }

  getPublicStatus(): { configured: boolean; status: 'ready' | 'not_configured' } {
    return this.isConfigured()
      ? { configured: true, status: 'ready' }
      : { configured: false, status: 'not_configured' };
  }

  async sendInvitationEmail(
    payload: InvitationEmailPayload,
  ): Promise<EmailDeliveryResult> {
    const smtp = this.getSmtpConfig();
    if (!smtp) {
      return { status: 'not_configured', code: 'smtp_not_configured' };
    }

    const message = buildInvitationEmail(payload);
    try {
      const transport = this.getTransporter(smtp);
      await transport.sendMail({
        from: smtp.from,
        to: payload.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      return { status: 'sent', code: 'smtp_accepted' };
    } catch (error) {
      this.logger.warn(
        `Invitation email delivery failed for locale=${payload.locale} (details redacted)`,
      );
      void error;
      return { status: 'failed', code: 'smtp_delivery_failed' };
    }
  }

  async sendPasswordResetEmail(
    payload: PasswordResetEmailPayload,
  ): Promise<EmailDeliveryResult> {
    const smtp = this.getSmtpConfig();
    if (!smtp) {
      return { status: 'not_configured', code: 'smtp_not_configured' };
    }

    const message = buildPasswordResetEmail(payload);
    try {
      const transport = this.getTransporter(smtp);
      await transport.sendMail({
        from: smtp.from,
        to: payload.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      return { status: 'sent', code: 'smtp_accepted' };
    } catch (error) {
      this.logger.warn(
        `Password reset email delivery failed for locale=${payload.locale} (details redacted)`,
      );
      void error;
      return { status: 'failed', code: 'smtp_delivery_failed' };
    }
  }

  /** Test-only / DI-friendly override. */
  setTransporterForTests(transporter: Transporter | null): void {
    this.transporter = transporter;
    this.transporterKey = transporter ? 'test' : null;
  }

  private getSmtpConfig(): SmtpRuntimeConfig | null {
    const host = this.config.get<string>('smtp.host')?.trim();
    const from = this.config.get<string>('smtp.from')?.trim();
    if (!host || !from) {
      return null;
    }

    const portRaw = this.config.get<number>('smtp.port');
    const port =
      typeof portRaw === 'number' && Number.isFinite(portRaw) ? portRaw : 587;
    if (port < 1 || port > 65535) {
      return null;
    }

    const secure = this.config.get<boolean>('smtp.secure') === true;
    const user = this.config.get<string>('smtp.user')?.trim() || undefined;
    const pass = this.config.get<string>('smtp.pass') || undefined;

    if ((user && !pass) || (!user && pass)) {
      this.logger.warn(
        'SMTP configuration incomplete: both SMTP_USER and SMTP_PASS are required together',
      );
      return null;
    }

    return { host, port, secure, user, pass, from };
  }

  private getTransporter(smtp: SmtpRuntimeConfig): Transporter {
    if (this.transporter && this.transporterKey === 'test') {
      return this.transporter;
    }
    const key = `${smtp.host}|${smtp.port}|${smtp.secure}|${smtp.user ?? ''}|${smtp.from}`;
    if (this.transporter && this.transporterKey === key) {
      return this.transporter;
    }

    this.transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: smtp.user
        ? {
            user: smtp.user,
            pass: smtp.pass,
          }
        : undefined,
    });
    this.transporterKey = key;
    return this.transporter;
  }
}
