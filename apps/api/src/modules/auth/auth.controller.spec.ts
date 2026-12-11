import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { AuthService, GENERIC_REGISTER_MESSAGE } from './auth.service';
import { SESSION_COOKIE_NAME } from '../../common/auth/session-cookie';

describe('AuthController registration contract', () => {
  let controller: AuthController;
  let authService: { register: jest.Mock; login: jest.Mock; logout: jest.Mock };
  let clearCookie: jest.Mock;
  let cookie: jest.Mock;
  let res: Response;

  beforeEach(() => {
    authService = {
      register: jest.fn().mockResolvedValue({ message: GENERIC_REGISTER_MESSAGE }),
      login: jest.fn(),
      logout: jest.fn(),
    };
    clearCookie = jest.fn();
    cookie = jest.fn();
    res = {
      clearCookie,
      cookie,
    } as unknown as Response;

    controller = new AuthController(
      authService as unknown as AuthService,
      {
        get: jest.fn((key: string) => {
          if (key === 'nodeEnv') return 'test';
          if (key === 'jwt.expiresIn') return '1h';
          return undefined;
        }),
      } as unknown as ConfigService,
    );
  });

  it('returns only a generic message and clears any session cookie', async () => {
    const body = await controller.register(
      { email: 'a@example.com', password: 'password1' },
      res,
    );

    expect(body).toEqual({ message: GENERIC_REGISTER_MESSAGE });
    expect(body).not.toHaveProperty('accessToken');
    expect(body).not.toHaveProperty('user');
    expect(clearCookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      expect.objectContaining({ httpOnly: true, path: '/' }),
    );
    expect(cookie).not.toHaveBeenCalled();
  });

  it('uses the same observable register outcome regardless of service create path', async () => {
    authService.register
      .mockResolvedValueOnce({ message: GENERIC_REGISTER_MESSAGE })
      .mockResolvedValueOnce({ message: GENERIC_REGISTER_MESSAGE });

    const a = await controller.register(
      { email: 'new@example.com', password: 'password1' },
      res,
    );
    const b = await controller.register(
      { email: 'old@example.com', password: 'password1' },
      res,
    );

    expect(a).toEqual(b);
    expect(clearCookie).toHaveBeenCalledTimes(2);
  });

  it('login omits accessToken by default and includes it when opted in', async () => {
    authService.login.mockResolvedValue({
      accessToken: 'tok',
      tokenType: 'Bearer',
      user: { id: 'u1', email: 'a@example.com', name: null },
    });

    const defaultBody = await controller.login(
      { email: 'a@example.com', password: 'password1' },
      { headers: {} } as Request,
      res,
    );
    expect(defaultBody).toEqual({
      user: { id: 'u1', email: 'a@example.com', name: null },
    });

    const optedIn = await controller.login(
      { email: 'a@example.com', password: 'password1' },
      {
        headers: { 'x-rateguard-token-response': 'bearer' },
      } as unknown as Request,
      res,
    );
    expect(optedIn).toEqual({
      accessToken: 'tok',
      tokenType: 'Bearer',
      user: { id: 'u1', email: 'a@example.com', name: null },
    });
  });
});
