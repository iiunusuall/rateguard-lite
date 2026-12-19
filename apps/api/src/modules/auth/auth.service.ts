import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import { UsersService } from '../users/users.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { RedisService } from '../../redis/redis.service';
import type { MailLocale } from '../mail/mail.types';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

const GENERIC_FORGOT_MESSAGE =
  'If an account exists for that email, password reset instructions will be processed.';

/** Enumeration-safe registration acknowledgement (no account-existence signal). */
export const GENERIC_REGISTER_MESSAGE =
  'If this email is available, your account was created. Sign in to continue.';

export const REVOKED_JTI_KEY_PREFIX = 'auth:revoked:jti:';

/**
 * bcrypt hash used only to keep unknown-email login timing close to a real
 * password comparison. Cost matches UsersService (12).
 */
const DUMMY_PASSWORD_HASH =
  '$2b$12$0rPOA5JZs6iLpNCQ3aFPe.JiK6ECeBj3KDx8sggYO4hkkCzOA5AaK';

export type AuthSessionPayload = {
  accessToken: string;
  tokenType: 'Bearer';
  user: { id: string; email: string; name: string | null };
};

export type RegisterResult = {
  message: string;
};

/** True only for email uniqueness conflicts (not unrelated DB errors). */
export function isEmailUniqueConflict(error: unknown): boolean {
  if (error instanceof ConflictException) {
    return true;
  }
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  ) {
    const target = error.meta?.target;
    const fields = Array.isArray(target)
      ? target.map(String)
      : typeof target === 'string'
        ? [target]
        : [];
    return fields.some((field) => field === 'email');
  }
  return false;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly mailService: MailService,
    private readonly redis: RedisService,
  ) {}

  async register(dto: RegisterDto): Promise<RegisterResult> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const existing = await this.usersService.findByEmail(normalizedEmail);

    // Always pay bcrypt cost before branching so timing is closer across paths.
    const passwordHash = await this.usersService.hashPassword(dto.password);

    if (existing) {
      // No session is ever issued from registration (ADV-01).
      return { message: GENERIC_REGISTER_MESSAGE };
    }

    try {
      const user = await this.usersService.createWithPasswordHash(
        normalizedEmail,
        passwordHash,
        dto.name,
      );
      await this.auditService.write({
        action: 'USER_REGISTERED',
        actorUserId: user.id,
        entityType: 'User',
        entityId: user.id,
      });
      // Account created; caller must sign in separately — never return a JWT here.
      return { message: GENERIC_REGISTER_MESSAGE };
    } catch (error) {
      // Unique email race (ConflictException or Prisma P2002 on email).
      if (isEmailUniqueConflict(error)) {
        return { message: GENERIC_REGISTER_MESSAGE };
      }
      throw error;
    }
  }

  async login(dto: LoginDto): Promise<AuthSessionPayload> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) {
      await this.usersService.validatePassword(
        { passwordHash: DUMMY_PASSWORD_HASH } as Parameters<
          UsersService['validatePassword']
        >[0],
        dto.password,
      );
      throw new UnauthorizedException('Invalid credentials');
    }

    const valid = await this.usersService.validatePassword(user, dto.password);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    await this.auditService.write({
      action: 'USER_LOGIN',
      actorUserId: user.id,
      entityType: 'User',
      entityId: user.id,
    });

    return this.buildAuthResponse(
      user.id,
      user.email,
      user.name,
      user.sessionVersion,
    );
  }

  async me(userId: string) {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new UnauthorizedException();
    }
    return { user: this.usersService.toSessionUser(user) };
  }

  /**
   * Revoke sessions for the authenticated user.
   *
   * Authoritative control: increment User.sessionVersion (invalidates ALL
   * outstanding JWTs for that user across every API instance).
   *
   * Optional: Redis jti denylist as a fast-path optimization only — logout
   * security must not depend on Redis reads.
   */
  async logout(rawToken: string | null | undefined): Promise<void> {
    if (!rawToken) {
      return;
    }

    let payload: { sub?: string; jti?: string; exp?: number; sv?: number };
    try {
      payload = this.jwtService.verify(rawToken) as {
        sub?: string;
        jti?: string;
        exp?: number;
        sv?: number;
      };
    } catch {
      return;
    }

    if (!payload.sub || typeof payload.sv !== 'number') {
      return;
    }

    const user = await this.usersService.findById(payload.sub);
    if (!user || user.sessionVersion !== payload.sv) {
      // Already-revoked or unknown sessions must not bump a newer login.
      return;
    }

    // Persistent revocation (required). Propagates to every instance via DB.
    await this.usersService.bumpSessionVersion(payload.sub);

    // Best-effort jti denylist — ignore Redis failures.
    if (payload.jti) {
      const nowSeconds = Math.floor(Date.now() / 1000);
      const ttlSeconds = Math.max(
        1,
        (payload.exp ?? nowSeconds) - nowSeconds,
      );
      try {
        await this.redis.setWithTtl(
          `${REVOKED_JTI_KEY_PREFIX}${payload.jti}`,
          '1',
          ttlSeconds,
        );
      } catch (error) {
        this.logger.warn(
          'Optional JWT jti denylist write failed after sessionVersion bump (details redacted)',
        );
        void error;
      }
    }
  }

  /** Optional fast-path; Redis outages must not re-enable revoked sessions. */
  async isJwtRevoked(jti: string): Promise<boolean> {
    try {
      const value = await this.redis.get(`${REVOKED_JTI_KEY_PREFIX}${jti}`);
      return value != null;
    } catch (error) {
      this.logger.warn(
        'Optional JWT jti denylist read failed; relying on sessionVersion',
      );
      void error;
      return false;
    }
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const generic = { message: GENERIC_FORGOT_MESSAGE };
    const user = await this.usersService.findByEmail(dto.email);
    const nodeEnv = this.configService.get<string>('nodeEnv') ?? 'development';
    const smtpConfigured = this.mailService.isConfigured();

    // Enumeration-safe: identical response whether or not the user exists.
    if (!user) {
      return generic;
    }

    // Production without SMTP: do not create an undeliverable token.
    if (nodeEnv === 'production' && !smtpConfigured) {
      this.logger.warn(
        'Password reset requested but SMTP is not configured (no token created)',
      );
      return generic;
    }

    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    const created = await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    await this.auditService.write({
      action: 'PASSWORD_RESET_REQUESTED',
      actorUserId: user.id,
      entityType: 'User',
      entityId: user.id,
    });

    if (smtpConfigured) {
      const delivery = await this.mailService.sendPasswordResetEmail({
        to: user.email,
        locale: this.resolveMailLocale(dto.email),
        name: user.name,
        expiresAt,
        resetUrl: this.buildResetUrl(rawToken),
      });
      if (delivery.status === 'failed') {
        this.logger.warn(
          'Password reset email delivery failed (details redacted)',
        );
        // Invalidate the unused token so a failed send does not leave a live secret.
        await this.prisma.passwordResetToken.update({
          where: { id: created.id },
          data: { usedAt: new Date() },
        });
      }
    }

    // Non-production only: explicit testing hook. Never expose in production.
    if (nodeEnv !== 'production') {
      return { ...generic, resetToken: rawToken };
    }

    return generic;
  }

  async resetPassword(dto: ResetPasswordDto) {
    const tokenHash = this.hashToken(dto.token);
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
    });

    if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    const passwordHash = await this.usersService.hashPassword(dto.password);
    const usedAt = new Date();

    await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordResetToken.updateMany({
        where: {
          id: record.id,
          usedAt: null,
          expiresAt: { gt: usedAt },
        },
        data: { usedAt },
      });
      if (consumed.count !== 1) {
        throw new BadRequestException('Invalid or expired reset token');
      }

      await tx.user.update({
        where: { id: record.userId },
        data: {
          passwordHash,
          sessionVersion: { increment: 1 },
        },
      });

      await tx.passwordResetToken.updateMany({
        where: {
          userId: record.userId,
          usedAt: null,
          id: { not: record.id },
        },
        data: { usedAt },
      });
    });

    await this.auditService.write({
      action: 'PASSWORD_RESET_COMPLETED',
      actorUserId: record.userId,
      entityType: 'User',
      entityId: record.userId,
    });

    return { message: 'Password updated successfully' };
  }

  buildAuthResponse(
    userId: string,
    email: string,
    name: string | null,
    sessionVersion: number,
  ): AuthSessionPayload {
    const jti = randomBytes(16).toString('hex');
    const accessToken = this.jwtService.sign({
      sub: userId,
      email,
      sv: sessionVersion,
      jti,
    });

    return {
      accessToken,
      tokenType: 'Bearer',
      user: { id: userId, email, name },
    };
  }

  private buildResetUrl(rawToken: string): string {
    const webOrigin =
      this.configService.get<string>('invitations.webOrigin') ??
      'http://localhost:3001';
    const base = webOrigin.replace(/\/+$/, '');
    return `${base}/reset-password?token=${encodeURIComponent(rawToken)}`;
  }

  private resolveMailLocale(_email: string): MailLocale {
    return 'en';
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
