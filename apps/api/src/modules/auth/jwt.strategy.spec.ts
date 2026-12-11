import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtStrategy } from './jwt.strategy';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

describe('JwtStrategy', () => {
  let strategy: JwtStrategy;
  let usersService: { findById: jest.Mock };
  let authService: { isJwtRevoked: jest.Mock };

  const user = {
    id: 'user-1',
    email: 'a@example.com',
    sessionVersion: 2,
  };

  beforeEach(() => {
    usersService = {
      findById: jest.fn().mockResolvedValue(user),
    };
    authService = {
      isJwtRevoked: jest.fn().mockResolvedValue(false),
    };

    strategy = new JwtStrategy(
      {
        getOrThrow: jest.fn().mockReturnValue('test-secret-at-least-32-chars!!'),
      } as unknown as ConfigService,
      usersService as unknown as UsersService,
      authService as unknown as AuthService,
    );
  });

  it('accepts a valid payload matching sessionVersion', async () => {
    await expect(
      strategy.validate({
        sub: 'user-1',
        email: 'a@example.com',
        sv: 2,
        jti: 'jti-1',
      }),
    ).resolves.toEqual({ userId: 'user-1', email: 'a@example.com' });
  });

  it('rejects revoked jti tokens', async () => {
    authService.isJwtRevoked.mockResolvedValue(true);
    await expect(
      strategy.validate({
        sub: 'user-1',
        email: 'a@example.com',
        sv: 2,
        jti: 'jti-1',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects tokens after sessionVersion bump (logout / password reset)', async () => {
    usersService.findById.mockResolvedValue({ ...user, sessionVersion: 3 });
    await expect(
      strategy.validate({
        sub: 'user-1',
        email: 'a@example.com',
        sv: 2,
        jti: 'jti-1',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects when Redis denylist is unavailable but sessionVersion advanced', async () => {
    authService.isJwtRevoked.mockResolvedValue(false);
    usersService.findById.mockResolvedValue({ ...user, sessionVersion: 4 });
    await expect(
      strategy.validate({
        sub: 'user-1',
        email: 'a@example.com',
        sv: 2,
        jti: 'jti-1',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('fails closed when the database lookup throws', async () => {
    usersService.findById.mockRejectedValue(new Error('db unavailable'));
    await expect(
      strategy.validate({
        sub: 'user-1',
        email: 'a@example.com',
        sv: 2,
        jti: 'jti-1',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects legacy payloads missing sv/jti', async () => {
    await expect(
      strategy.validate({
        sub: 'user-1',
        email: 'a@example.com',
      } as never),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
