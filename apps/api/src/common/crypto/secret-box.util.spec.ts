import {
  decryptSecret,
  encryptSecret,
  generateWebhookSigningSecret,
  isEncryptionKeyConfigured,
  parseEncryptionKey,
  signWebhookPayload,
  signingSecretHint,
} from './secret-box.util';

describe('secret-box util', () => {
  const key = Buffer.alloc(32, 7);

  it('parses hex and base64 encryption keys', () => {
    const hex = key.toString('hex');
    expect(parseEncryptionKey(hex).equals(key)).toBe(true);
    expect(parseEncryptionKey(key.toString('base64')).equals(key)).toBe(true);
    expect(isEncryptionKeyConfigured(hex)).toBe(true);
    expect(isEncryptionKeyConfigured('')).toBe(false);
  });

  it('round-trips encrypted secrets', () => {
    const secret = generateWebhookSigningSecret();
    const enc = encryptSecret(secret, key);
    expect(enc.startsWith('v1.')).toBe(true);
    expect(enc).not.toContain(secret);
    expect(decryptSecret(enc, key)).toBe(secret);
    expect(signingSecretHint(secret)).toBe(secret.slice(-4));
  });

  it('signs webhook payloads deterministically', () => {
    const body = '{"ok":true}';
    const a = signWebhookPayload('secret', 1700000000, body);
    const b = signWebhookPayload('secret', 1700000000, body);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(signWebhookPayload('other', 1700000000, body)).not.toBe(a);
  });
});
