import { buildPasswordResetEmail } from './password-reset-email.templates';

describe('buildPasswordResetEmail', () => {
  it('escapes user-controlled content in HTML for English and Persian', () => {
    const en = buildPasswordResetEmail({
      to: 'user@example.com',
      locale: 'en',
      name: '<script>alert(1)</script>',
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
      resetUrl: 'https://app.example.com/reset-password?token=abc',
    });
    expect(en.html).not.toContain('<script>');
    expect(en.html).toContain('&lt;script&gt;');
    expect(en.text).toContain('https://app.example.com/reset-password?token=abc');

    const fa = buildPasswordResetEmail({
      to: 'user@example.com',
      locale: 'fa',
      name: 'کاربر',
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
      resetUrl: 'https://app.example.com/reset-password?token=abc',
    });
    expect(fa.html).toContain('dir="rtl"');
    expect(fa.subject).toContain('بازنشانی');
  });
});
