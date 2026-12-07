import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';
import { UsersService } from '../users/users.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import type { MailLocale } from '../mail/mail.types';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

const GENERIC_FORGOT_MESSAGE =
  'If an account exists for that email, password reset instructions will be processed.';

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
  ) {}

  async register(dto: RegisterDto) {
    const user = await this.usersService.create(
      dto.email,
      dto.password,
      dto.name,
    );
    await this.auditService.write({
      action: 'USER_REGISTERED',
      actorUserId: user.id,
      entityType: 'User',
      entityId: user.id,
    });
    return this.buildAuthResponse(user.id, user.email, user.name);
  }

  async login(dto: LoginDto) {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) {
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

    return this.buildAuthResponse(user.id, user.email, user.name);
  }

  async me(userId: string) {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new UnauthorizedException();
    }
    return { user: this.usersService.toSessionUser(user) };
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

    await this.usersService.updatePassword(record.userId, dto.password);

    const usedAt = new Date();
    // Single-use: mark this token and invalidate any other unused tokens for the user.
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt },
      }),
      this.prisma.passwordResetToken.updateMany({
        where: {
          userId: record.userId,
          usedAt: null,
          id: { not: record.id },
        },
        data: { usedAt },
      }),
    ]);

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
  ): { accessToken: string; tokenType: 'Bearer'; user: { id: string; email: string; name: string | null } } {
    const accessToken = this.jwtService.sign({
      sub: userId,
      email,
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
