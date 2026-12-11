import { CookieOptions, Request, Response } from 'express';
import { SESSION_COOKIE_NAME } from '@rateguard/shared';

export { SESSION_COOKIE_NAME };

/** Opt-in header for clients that need a Bearer token in the JSON body. */
export const TOKEN_RESPONSE_HEADER = 'x-rateguard-token-response';
export const TOKEN_RESPONSE_BEARER = 'bearer';

export function wantsBearerTokenInBody(req: Request): boolean {
  const raw = req.headers[TOKEN_RESPONSE_HEADER];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (value ?? '').trim().toLowerCase() === TOKEN_RESPONSE_BEARER;
}

/** Prefer HttpOnly cookie; fall back to Authorization Bearer. */
export function extractSessionToken(req: Request): string | null {
  const cookies = req.cookies as Record<string, string> | undefined;
  const cookieToken = cookies?.[SESSION_COOKIE_NAME];
  if (cookieToken) {
    return cookieToken;
  }
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.toLowerCase().startsWith('bearer ')) {
    const token = header.slice(7).trim();
    return token.length > 0 ? token : null;
  }
  return null;
}

export function buildSessionCookieOptions(
  nodeEnv: string,
  maxAgeMs: number,
): CookieOptions {
  return {
    httpOnly: true,
    secure: nodeEnv === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  };
}

export function setSessionCookie(
  res: Response,
  token: string,
  nodeEnv: string,
  maxAgeMs: number,
): void {
  res.cookie(
    SESSION_COOKIE_NAME,
    token,
    buildSessionCookieOptions(nodeEnv, maxAgeMs),
  );
}

export function clearSessionCookie(res: Response, nodeEnv: string): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: nodeEnv === 'production',
    sameSite: 'lax',
    path: '/',
  });
}

/** Parse JWT expiresIn like `1h`, `30m`, `7d` into milliseconds. */
export function parseExpiresInToMs(expiresIn: string): number {
  const match = /^(\d+)([smhd])$/i.exec(expiresIn.trim());
  if (!match) {
    return 60 * 60 * 1000;
  }
  const value = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  switch (unit) {
    case 's':
      return value * 1000;
    case 'm':
      return value * 60 * 1000;
    case 'h':
      return value * 60 * 60 * 1000;
    case 'd':
      return value * 24 * 60 * 60 * 1000;
    default:
      return 60 * 60 * 1000;
  }
}
