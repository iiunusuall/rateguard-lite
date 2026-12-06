import { createHash, randomBytes } from 'crypto';

export function generateRawApiKey(): { rawKey: string; keyPrefix: string } {
  const secret = randomBytes(24).toString('base64url');
  const rawKey = `rg_live_${secret}`;
  const keyPrefix = rawKey.slice(0, 16);
  return { rawKey, keyPrefix };
}

export function hashApiKey(rawKey: string): string {
  return createHash('sha256').update(rawKey).digest('hex');
}
