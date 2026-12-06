jest.mock('@nestjs/jwt', () => ({
  JwtService: jest.fn().mockImplementation(() => ({
    sign: jest.fn().mockReturnValue('signed-token'),
  })),
}));

import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';

describe('AuthService', () => {
  let authService: AuthService;
  let usersService: jest.Mocked<Pick<
    UsersService,
    'create' | 'findByEmail' | 'validatePassword'
  >>;
  let jwtService: { sign: jest.Mock };

  beforeEach(() => {
    usersService = {
      create: jest.fn(),
      findByEmail: jest.fn(),
      validatePassword: jest.fn(),
    };

    jwtService = {
      sign: jest.fn().mockReturnValue('signed-token'),
    };

    authService = new AuthService(
      usersService as unknown as UsersService,
      jwtService as unknown as JwtService,
    );
  });

  it('registers a user and returns an access token', async () => {
    usersService.create.mockResolvedValue({
      id: 'user-1',
      email: 'a@example.com',
      passwordHash: 'hash',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await authService.register({
      email: 'a@example.com',
      password: 'password1',
    });

    expect(result.accessToken).toBe('signed-token');
    expect(result.user.email).toBe('a@example.com');
  });

  it('rejects login with invalid credentials', async () => {
    usersService.findByEmail.mockResolvedValue(null);

    await expect(
      authService.login({ email: 'a@example.com', password: 'password1' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('logs in with valid credentials', async () => {
    usersService.findByEmail.mockResolvedValue({
      id: 'user-1',
      email: 'a@example.com',
      passwordHash: 'hash',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    usersService.validatePassword.mockResolvedValue(true);

    const result = await authService.login({
      email: 'a@example.com',
      password: 'password1',
    });

    expect(result.accessToken).toBe('signed-token');
  });
});
