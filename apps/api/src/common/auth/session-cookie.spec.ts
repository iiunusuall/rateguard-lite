import type { Request } from 'express';
import {
  extractSessionToken,
  SESSION_COOKIE_NAME,
  wantsBearerTokenInBody,
} from './session-cookie';

describe('session-cookie helpers', () => {
  it('detects bearer token response opt-in header', () => {
    const req = {
      headers: { 'x-rateguard-token-response': 'bearer' },
    } as unknown as Request;
    expect(wantsBearerTokenInBody(req)).toBe(true);
  });

  it('ignores missing or unrelated token-response headers', () => {
    expect(
      wantsBearerTokenInBody({ headers: {} } as unknown as Request),
    ).toBe(false);
    expect(
      wantsBearerTokenInBody({
        headers: { 'x-rateguard-token-response': 'cookie' },
      } as unknown as Request),
    ).toBe(false);
  });

  it('prefers the session cookie over Authorization', () => {
    const req = {
      cookies: { [SESSION_COOKIE_NAME]: 'cookie-token' },
      headers: { authorization: 'Bearer header-token' },
    } as unknown as Request;
    expect(extractSessionToken(req)).toBe('cookie-token');
  });

  it('falls back to Authorization Bearer', () => {
    const req = {
      cookies: {},
      headers: { authorization: 'Bearer header-token' },
    } as unknown as Request;
    expect(extractSessionToken(req)).toBe('header-token');
  });
});
