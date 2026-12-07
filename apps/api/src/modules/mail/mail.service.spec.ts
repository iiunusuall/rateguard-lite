import { ConfigService } from '@nestjs/config';
import { MailService } from './mail.service';
import { escapeHtml } from './invitation-email.templates';
import { buildInvitationEmail } from './invitation-email.templates';

describe('MailService', () => {
  function makeConfig(values: Record<string, unknown>) {
    return {
      get: jest.fn((key: string) => values[key]),
    } as unknown as ConfigService;
  }

  it('reports not configured when SMTP host/from missing', () => {
    const service = new MailService(
      makeConfig({
        'smtp.host': undefined,
        'smtp.from': undefined,
      }),
    );
    expect(service.isConfigured()).toBe(false);
    expect(service.getPublicStatus()).toEqual({
      configured: false,
      status: 'not_configured',
    });
  });

  it('rejects incomplete user/pass pairs', () => {
    const service = new MailService(
      makeConfig({
        'smtp.host': 'smtp.example.com',
        'smtp.from': 'noreply@example.com',
        'smtp.port': 587,
        'smtp.secure': false,
        'smtp.user': 'user',
        'smtp.pass': undefined,
      }),
    );
    expect(service.isConfigured()).toBe(false);
  });

  it('reports ready when host and from are present', () => {
    const service = new MailService(
      makeConfig({
        'smtp.host': 'smtp.example.com',
        'smtp.from': 'noreply@example.com',
        'smtp.port': 587,
        'smtp.secure': false,
      }),
    );
    expect(service.isConfigured()).toBe(true);
    expect(service.getPublicStatus()).toEqual({
      configured: true,
      status: 'ready',
    });
  });

  it('returns sent when transport accepts mail', async () => {
    const service = new MailService(
      makeConfig({
        'smtp.host': 'smtp.example.com',
        'smtp.from': 'noreply@example.com',
        'smtp.port': 587,
        'smtp.secure': false,
      }),
    );
    const sendMail = jest.fn().mockResolvedValue({ messageId: '1' });
    service.setTransporterForTests({ sendMail } as never);

    const result = await service.sendInvitationEmail({
      to: 'a@example.com',
      locale: 'en',
      organizationName: 'Acme <script>',
      role: 'MEMBER',
      inviterName: 'Owner',
      inviterEmail: 'owner@example.com',
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
      inviteUrl: 'http://localhost:3001/invitations/accept?token=abc',
    });

    expect(result.status).toBe('sent');
    expect(sendMail).toHaveBeenCalled();
    const args = sendMail.mock.calls[0][0];
    expect(JSON.stringify(args)).not.toContain('SMTP_PASS');
    expect(args.html).toContain('Acme &lt;script&gt;');
    expect(args.html).not.toContain('<script>');
  });

  it('returns failed without leaking SMTP details', async () => {
    const service = new MailService(
      makeConfig({
        'smtp.host': 'smtp.example.com',
        'smtp.from': 'noreply@example.com',
        'smtp.port': 587,
        'smtp.secure': true,
        'smtp.user': 'user',
        'smtp.pass': 'super-secret',
      }),
    );
    service.setTransporterForTests({
      sendMail: jest.fn().mockRejectedValue(new Error('auth failed for super-secret')),
    } as never);

    const result = await service.sendInvitationEmail({
      to: 'a@example.com',
      locale: 'fa',
      organizationName: 'سازمان',
      role: 'MEMBER',
      inviterName: null,
      inviterEmail: 'owner@example.com',
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
      inviteUrl: 'http://localhost:3001/invitations/accept?token=abc',
    });

    expect(result).toEqual({
      status: 'failed',
      code: 'smtp_delivery_failed',
    });
    expect(JSON.stringify(result)).not.toContain('super-secret');
  });
});

describe('invitation email templates', () => {
  it('escapes HTML and supports Persian RTL', () => {
    expect(escapeHtml(`a<b>"c"`)).toBe('a&lt;b&gt;&quot;c&quot;');
    const fa = buildInvitationEmail({
      to: 'a@example.com',
      locale: 'fa',
      organizationName: 'Org & Co',
      role: 'MEMBER',
      inviterName: 'Ali',
      inviterEmail: 'ali@example.com',
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
      inviteUrl: 'http://localhost:3001/invitations/accept?token=abc',
    });
    expect(fa.html).toContain('dir="rtl"');
    expect(fa.html).toContain('Org &amp; Co');
    expect(fa.text).toContain('پذیرش دعوت');
    expect(fa.subject).toContain('Org & Co');
  });

  it('supports English LTR', () => {
    const en = buildInvitationEmail({
      to: 'a@example.com',
      locale: 'en',
      organizationName: 'Acme',
      role: 'ADMIN',
      inviterName: null,
      inviterEmail: 'owner@example.com',
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
      inviteUrl: 'http://localhost:3001/invitations/accept?token=abc',
    });
    expect(en.html).toContain('dir="ltr"');
    expect(en.text).toContain('Accept invitation');
  });
});
