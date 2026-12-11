import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-jwt';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { AuthUser } from '../../common/decorators/current-user.decorator';
import { extractSessionToken } from '../../common/auth/session-cookie';

export type JwtPayload = {
  sub: string;
  email: string;
  /** Session version at issuance; must match User.sessionVersion. */
  sv: number;
  /** Unique token id for optional Redis denylist fast-path. */
  jti: string;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly authService: AuthService,
  ) {
    super({
      jwtFromRequest: extractSessionToken,
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('jwt.secret'),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthUser> {
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.jti !== 'string' ||
      typeof payload.sv !== 'number'
    ) {
      throw new UnauthorizedException();
    }

    // Optional fast-path; Redis outage must not re-enable revoked tokens.
    if (await this.authService.isJwtRevoked(payload.jti)) {
      throw new UnauthorizedException();
    }

    let user;
    try {
      user = await this.usersService.findById(payload.sub);
    } catch {
      // Fail closed: cannot verify persistent sessionVersion.
      throw new UnauthorizedException();
    }

    if (!user) {
      throw new UnauthorizedException();
    }

    if (user.sessionVersion !== payload.sv) {
      throw new UnauthorizedException();
    }

    return { userId: user.id, email: user.email };
  }
}
