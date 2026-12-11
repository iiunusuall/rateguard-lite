jest.mock('@nestjs/jwt', () => ({
  JwtService: jest.fn().mockImplementation(() => ({
    sign: jest.fn().mockReturnValue('signed-token'),
    verify: jest.fn(),
  })),
}));

import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import {
  AuthService,
  GENERIC_REGISTER_MESSAGE,
  REVOKED_JTI_KEY_PREFIX,
  isEmailUniqueConflict,
} from './auth.service';
import { UsersService } from '../users/users.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { RedisService } from '../../redis/redis.service';

describe('isEmailUniqueConflict', () => {
  it('maps ConflictException and email P2002 only', () => {
    expect(isEmailUniqueConflict(new ConflictException('dup'))).toBe(true);
    expect(
      isEmailUniqueConflict(
        new Prisma.PrismaClientKnownRequestError('Unique', {
          code: 'P2002',
          clientVersion: 'test',
          meta: { target: ['email'] },
        }),
      ),
    ).toBe(true);
    expect(
      isEmailUniqueConflict(
        new Prisma.PrismaClientKnownRequestError('Unique', {
          code: 'P2002',
          clientVersion: 'test',
          meta: { target: ['slug'] },
        }),
      ),
    ).toBe(false);
    expect(isEmailUniqueConflict(new Error('db down'))).toBe(false);
  });
});

describe('AuthService', () => {
  let authService: AuthService;
  let usersService: jest.Mocked<
    Pick<
      UsersService,
      | 'create'
      | 'createWithPasswordHash'
      | 'hashPassword'
      | 'findByEmail'
      | 'validatePassword'
      | 'toSessionUser'
      | 'updatePassword'
      | 'bumpSessionVersion'
      | 'findById'
    >
  >;
  let jwtService: { sign: jest.Mock; verify: jest.Mock };
  let auditService: { write: jest.Mock };
  let prisma: {
    passwordResetToken: {
      create: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let mailService: {
    isConfigured: jest.Mock;
    sendPasswordResetEmail: jest.Mock;
  };
  let redis: { setWithTtl: jest.Mock; get: jest.Mock };
  let configGet: jest.Mock;

  const existingUser = {
    id: 'user-1',
    email: 'a@example.com',
    name: 'Ada',
    passwordHash: 'hash',
    sessionVersion: 0,
    emailVerifiedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    usersService = {
      create: jest.fn(),
      createWithPasswordHash: jest.fn(),
      hashPassword: jest.fn().mockResolvedValue('hashed'),
      findByEmail: jest.fn(),
      validatePassword: jest.fn(),
      toSessionUser: jest.fn(),
      updatePassword: jest.fn(),
      bumpSessionVersion: jest.fn().mockResolvedValue(1),
      findById: jest.fn(),
    };

    jwtService = {
      sign: jest.fn().mockReturnValue('signed-token'),
      verify: jest.fn(),
    };

    auditService = {
      write: jest.fn().mockResolvedValue({}),
    };

    prisma = {
      passwordResetToken: {
        create: jest.fn().mockResolvedValue({ id: 'tok-1' }),
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction: jest.fn().mockImplementation(async (ops: unknown[]) => ops),
    };

    mailService = {
      isConfigured: jest.fn().mockReturnValue(false),
      sendPasswordResetEmail: jest.fn().mockResolvedValue({
        status: 'not_configured',
        code: 'smtp_not_configured',
      }),
    };

    redis = {
      setWithTtl: jest.fn().mockResolvedValue(undefined),
      get: jest.fn().mockResolvedValue(null),
    };

    configGet = jest.fn((key: string) => {
      if (key === 'nodeEnv') return 'development';
      if (key === 'invitations.webOrigin') return 'http://localhost:3001';
      return undefined;
    });

    authService = new AuthService(
      usersService as unknown as UsersService,
      jwtService as unknown as JwtService,
      { get: configGet } as unknown as ConfigService,
      prisma as unknown as PrismaService,
      auditService as unknown as AuditService,
      mailService as unknown as MailService,
      redis as unknown as RedisService,
    );
  });

  it('registers a new user without issuing a session token', async () => {
    usersService.findByEmail.mockResolvedValue(null);
    usersService.createWithPasswordHash.mockResolvedValue(existingUser);

    const result = await authService.register({
      email: 'a@example.com',
      password: 'password1',
    });

    expect(usersService.hashPassword).toHaveBeenCalledWith('password1');
    expect(result).toEqual({ message: GENERIC_REGISTER_MESSAGE });
    expect(result).not.toHaveProperty('session');
    expect(jwtService.sign).not.toHaveBeenCalled();
    expect(auditService.write).toHaveBeenCalled();
  });

  it('returns the same register message for an existing email without creating', async () => {
    usersService.findByEmail.mockResolvedValue(existingUser);

    const result = await authService.register({
      email: 'a@example.com',
      password: 'password1',
    });

    expect(usersService.hashPassword).toHaveBeenCalledWith('password1');
    expect(usersService.createWithPasswordHash).not.toHaveBeenCalled();
    expect(result).toEqual({ message: GENERIC_REGISTER_MESSAGE });
  });

  it('maps Prisma email P2002 races to the generic register message', async () => {
    usersService.findByEmail.mockResolvedValue(null);
    usersService.createWithPasswordHash.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint', {
        code: 'P2002',
        clientVersion: 'test',
        meta: { target: ['email'] },
      }),
    );

    const result = await authService.register({
      email: 'race@example.com',
      password: 'password1',
    });

    expect(result).toEqual({ message: GENERIC_REGISTER_MESSAGE });
  });

  it('does not map unrelated database failures to register success', async () => {
    usersService.findByEmail.mockResolvedValue(null);
    usersService.createWithPasswordHash.mockRejectedValue(
      new Error('connection reset'),
    );

    await expect(
      authService.register({
        email: 'x@example.com',
        password: 'password1',
      }),
    ).rejects.toThrow('connection reset');
  });

  it('uses identical register messages for new and existing emails', async () => {
    usersService.findByEmail.mockResolvedValueOnce(existingUser);
    const existing = await authService.register({
      email: 'a@example.com',
      password: 'password1',
    });

    usersService.findByEmail.mockResolvedValueOnce(null);
    usersService.createWithPasswordHash.mockResolvedValueOnce(existingUser);
    const created = await authService.register({
      email: 'b@example.com',
      password: 'password1',
    });

    expect(existing).toEqual(created);
  });

  it('rejects login with invalid credentials', async () => {
    usersService.findByEmail.mockResolvedValue(null);

    await expect(
      authService.login({ email: 'a@example.com', password: 'password1' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('logs in with valid credentials and signs sv+jti claims', async () => {
    usersService.findByEmail.mockResolvedValue({
      ...existingUser,
      sessionVersion: 3,
    });
    usersService.validatePassword.mockResolvedValue(true);

    const result = await authService.login({
      email: 'a@example.com',
      password: 'password1',
    });

    expect(result.accessToken).toBe('signed-token');
    expect(result.user.name).toBe('Ada');
    expect(jwtService.sign).toHaveBeenCalledWith(
      expect.objectContaining({ sv: 3, jti: expect.any(String) }),
    );
  });

  it('always bumps sessionVersion on logout and best-effort writes Redis', async () => {
    const exp = Math.floor(Date.now() / 1000) + 120;
    jwtService.verify.mockReturnValue({
      sub: 'user-1',
      jti: 'abc123',
      exp,
      sv: 0,
    });

    await authService.logout('raw-token');

    expect(usersService.bumpSessionVersion).toHaveBeenCalledWith('user-1');
    expect(redis.setWithTtl).toHaveBeenCalledWith(
      `${REVOKED_JTI_KEY_PREFIX}abc123`,
      '1',
      expect.any(Number),
    );
  });

  it('still bumps sessionVersion when Redis denylist write fails', async () => {
    jwtService.verify.mockReturnValue({
      sub: 'user-1',
      jti: 'abc123',
      exp: Math.floor(Date.now() / 1000) + 60,
      sv: 0,
    });
    redis.setWithTtl.mockRejectedValue(new Error('redis down'));

    await authService.logout('raw-token');

    expect(usersService.bumpSessionVersion).toHaveBeenCalledWith('user-1');
  });

  it('treats optional Redis denylist read failures as not-revoked (sessionVersion is authoritative)', async () => {
    redis.get.mockResolvedValueOnce('1');
    await expect(authService.isJwtRevoked('abc')).resolves.toBe(true);

    redis.get.mockRejectedValueOnce(new Error('redis down'));
    await expect(authService.isJwtRevoked('abc')).resolves.toBe(false);
  });

  it('returns a generic forgot-password response for unknown emails', async () => {
    usersService.findByEmail.mockResolvedValue(null);
    const result = await authService.forgotPassword({
      email: 'missing@example.com',
    });
    expect(result.message).toContain('If an account exists');
    expect(result).not.toHaveProperty('resetToken');
    expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();
    expect(mailService.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('does not persist a production reset token when SMTP is unavailable', async () => {
    configGet.mockImplementation((key: string) => {
      if (key === 'nodeEnv') return 'production';
      if (key === 'invitations.webOrigin') return 'https://app.example.com';
      return undefined;
    });
    mailService.isConfigured.mockReturnValue(false);
    usersService.findByEmail.mockResolvedValue(existingUser);

    const result = await authService.forgotPassword({
      email: 'a@example.com',
    });

    expect(result).toEqual({
      message: expect.stringContaining('If an account exists'),
    });
    expect(result).not.toHaveProperty('resetToken');
    expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();
    expect(mailService.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('returns the same generic message for known and unknown users when production SMTP is off', async () => {
    configGet.mockImplementation((key: string) => {
      if (key === 'nodeEnv') return 'production';
      return undefined;
    });
    mailService.isConfigured.mockReturnValue(false);

    usersService.findByEmail.mockResolvedValue(null);
    const unknown = await authService.forgotPassword({
      email: 'missing@example.com',
    });

    usersService.findByEmail.mockResolvedValue(existingUser);
    const known = await authService.forgotPassword({
      email: 'a@example.com',
    });

    expect(known).toEqual(unknown);
    expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();
  });

  it('creates a hashed token and sends email when SMTP succeeds in production', async () => {
    configGet.mockImplementation((key: string) => {
      if (key === 'nodeEnv') return 'production';
      if (key === 'invitations.webOrigin') return 'https://app.example.com';
      return undefined;
    });
    mailService.isConfigured.mockReturnValue(true);
    mailService.sendPasswordResetEmail.mockResolvedValue({
      status: 'sent',
      code: 'smtp_accepted',
    });
    usersService.findByEmail.mockResolvedValue(existingUser);

    const result = await authService.forgotPassword({
      email: 'a@example.com',
    });

    expect(result).not.toHaveProperty('resetToken');
    expect(prisma.passwordResetToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          tokenHash: expect.any(String),
          expiresAt: expect.any(Date),
        }),
      }),
    );
    const createdHash = prisma.passwordResetToken.create.mock.calls[0][0].data
      .tokenHash as string;
    expect(createdHash).toMatch(/^[a-f0-9]{64}$/);

    expect(mailService.sendPasswordResetEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'a@example.com',
        resetUrl: expect.stringContaining(
          'https://app.example.com/reset-password?token=',
        ),
      }),
    );
    const resetUrl = mailService.sendPasswordResetEmail.mock.calls[0][0]
      .resetUrl as string;
    const rawFromUrl = new URL(resetUrl).searchParams.get('token') ?? '';
    expect(rawFromUrl.length).toBeGreaterThan(32);
    expect(createdHash).not.toBe(rawFromUrl);
    expect(prisma.passwordResetToken.update).not.toHaveBeenCalled();
  });

  it('invalidates the token when SMTP delivery fails', async () => {
    configGet.mockImplementation((key: string) => {
      if (key === 'nodeEnv') return 'production';
      if (key === 'invitations.webOrigin') return 'https://app.example.com';
      return undefined;
    });
    mailService.isConfigured.mockReturnValue(true);
    mailService.sendPasswordResetEmail.mockResolvedValue({
      status: 'failed',
      code: 'smtp_delivery_failed',
    });
    usersService.findByEmail.mockResolvedValue(existingUser);

    const result = await authService.forgotPassword({
      email: 'a@example.com',
    });

    expect(result).not.toHaveProperty('resetToken');
    expect(prisma.passwordResetToken.create).toHaveBeenCalled();
    expect(prisma.passwordResetToken.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'tok-1' },
        data: { usedAt: expect.any(Date) },
      }),
    );
  });

  it('preserves non-production resetToken testing hook without SMTP', async () => {
    mailService.isConfigured.mockReturnValue(false);
    usersService.findByEmail.mockResolvedValue(existingUser);

    const result = await authService.forgotPassword({
      email: 'a@example.com',
    });

    expect(
      (result as { resetToken?: string }).resetToken,
    ).toEqual(expect.any(String));
    expect(prisma.passwordResetToken.create).toHaveBeenCalled();
    expect(mailService.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('invalidates sibling unused reset tokens after a successful reset', async () => {
    prisma.passwordResetToken.findUnique.mockResolvedValue({
      id: 'tok-1',
      userId: 'user-1',
      tokenHash: 'hash',
      usedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    usersService.updatePassword.mockResolvedValue(undefined);

    await authService.resetPassword({
      token: 'raw-token-value',
      password: 'password2',
    });

    expect(usersService.updatePassword).toHaveBeenCalledWith(
      'user-1',
      'password2',
    );
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(prisma.passwordResetToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          usedAt: null,
          id: { not: 'tok-1' },
        }),
      }),
    );
  });
});
