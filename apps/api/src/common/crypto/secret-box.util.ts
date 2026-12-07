import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;
const VERSION = 'v1';

export class SecretBoxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecretBoxError';
  }
}

/** Parse ENCRYPTION_KEY as 32 raw bytes from base64 or 64-char hex. */
export function parseEncryptionKey(raw: string | undefined | null): Buffer {
  if (!raw || !raw.trim()) {
    throw new SecretBoxError('ENCRYPTION_KEY is not configured');
  }
  const value = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(value)) {
    return Buffer.from(value, 'hex');
  }
  let decoded: Buffer;
  try {
    decoded = Buffer.from(value, 'base64');
  } catch {
    throw new SecretBoxError('ENCRYPTION_KEY must be 32-byte base64 or 64-char hex');
  }
  if (decoded.length !== KEY_BYTES) {
    throw new SecretBoxError('ENCRYPTION_KEY must decode to exactly 32 bytes');
  }
  return decoded;
}

export function isEncryptionKeyConfigured(raw: string | undefined | null): boolean {
  try {
    parseEncryptionKey(raw);
    return true;
  } catch {
    return false;
  }
}

/** Encrypt a UTF-8 secret. Output: v1.<iv_b64>.<tag_b64>.<ciphertext_b64> */
export function encryptSecret(plaintext: string, encryptionKey: Buffer): string {
  if (encryptionKey.length !== KEY_BYTES) {
    throw new SecretBoxError('Encryption key must be 32 bytes');
  }
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, encryptionKey, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    VERSION,
    iv.toString('base64'),
    tag.toString('base64'),
    ciphertext.toString('base64'),
  ].join('.');
}

export function decryptSecret(payload: string, encryptionKey: Buffer): string {
  const parts = payload.split('.');
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new SecretBoxError('Unsupported secret ciphertext format');
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const data = Buffer.from(dataB64, 'base64');
  const decipher = createDecipheriv(ALGORITHM, encryptionKey, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(data), decipher.final()]);
  return plaintext.toString('utf8');
}

export function generateWebhookSigningSecret(): string {
  return `whsec_${randomBytes(32).toString('base64url')}`;
}

export function signingSecretHint(secret: string): string {
  if (secret.length <= 4) return secret;
  return secret.slice(-4);
}

/** HMAC-SHA256 hex digest over `${timestamp}.${body}`. */
export function signWebhookPayload(
  secret: string,
  timestampUnixSeconds: number,
  body: string,
): string {
  return createHmac('sha256', secret)
    .update(`${timestampUnixSeconds}.${body}`, 'utf8')
    .digest('hex');
}
