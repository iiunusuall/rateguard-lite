import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { AuthRateLimitGuard } from './auth-rate-limit.guard';
import { JwtAuthGuard } from './jwt-auth.guard';
import {
  CurrentUser,
  type AuthUser,
} from '../../common/decorators/current-user.decorator';
import {
  clearSessionCookie,
  extractSessionToken,
  parseExpiresInToMs,
  setSessionCookie,
  wantsBearerTokenInBody,
} from '../../common/auth/session-cookie';

@ApiTags('auth')
@Controller('v1/auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  @Post('register')
  @HttpCode(200)
  @UseGuards(AuthRateLimitGuard)
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.register(dto);
    const nodeEnv = this.configService.get<string>('nodeEnv') ?? 'development';
    // Never issue a session from registration. Clear any prior cookie so a
    // leftover authenticated session cannot create a false /me oracle.
    clearSessionCookie(res, nodeEnv);
    return { message: result.message };
  }

  @Post('login')
  @HttpCode(200)
  @UseGuards(AuthRateLimitGuard)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(dto);
    this.applySessionCookie(res, result.accessToken);
    if (wantsBearerTokenInBody(req)) {
      return result;
    }
    return { user: result.user };
  }

  @Post('logout')
  @HttpCode(200)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.logout(extractSessionToken(req));
    const nodeEnv = this.configService.get<string>('nodeEnv') ?? 'development';
    clearSessionCookie(res, nodeEnv);
    return { message: 'Logged out' };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: AuthUser) {
    return this.authService.me(user.userId);
  }

  @Post('forgot-password')
  @HttpCode(200)
  @UseGuards(AuthRateLimitGuard)
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Post('reset-password')
  @HttpCode(200)
  @UseGuards(AuthRateLimitGuard)
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  private applySessionCookie(res: Response, accessToken: string): void {
    const nodeEnv = this.configService.get<string>('nodeEnv') ?? 'development';
    const expiresIn =
      this.configService.get<string>('jwt.expiresIn') ?? '1h';
    setSessionCookie(
      res,
      accessToken,
      nodeEnv,
      parseExpiresInToMs(expiresIn),
    );
  }
}
