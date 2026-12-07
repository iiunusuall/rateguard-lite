import { createHash, randomBytes, timingSafeEqual } from 'crypto';

export function normalizeInviteEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function generateInvitationToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function invitationTokensEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

export function buildInviteUrl(webOrigin: string, rawToken: string): string {
  const base = webOrigin.replace(/\/$/, '');
  return `${base}/invitations/accept?token=${encodeURIComponent(rawToken)}`;
}
