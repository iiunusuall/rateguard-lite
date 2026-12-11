import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { RedisService } from '../../redis/redis.service';

@Injectable()
export class AuthRateLimitGuard implements CanActivate {
  private readonly logger = new Logger(AuthRateLimitGuard.name);

  constructor(
    private readonly redis: RedisService,
    private readonly configService: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const ip = request.ip || request.socket.remoteAddress || 'unknown';
    const limit = this.configService.get<number>('authRateLimitPerMinute') ?? 20;
    const minuteKey = this.minuteBucket();
    const redisKey = `rl:auth:${ip}:${minuteKey}`;
    const failOpen = this.configService.get<boolean>('rateLimitFailOpen') === true;

    try {
      const count = await this.redis.incrWithTtl(redisKey, 120);
      if (count > limit) {
        throw new HttpException(
          {
            statusCode: HttpStatus.TOO_MANY_REQUESTS,
            error: 'Too Many Requests',
            message: 'Auth rate limit exceeded. Try again later.',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }

      // Never expose Redis connection details or stacks to clients.
      void error;

      if (!failOpen) {
        this.logger.warn(
          'Auth rate limit backend unavailable; fail-closed (503)',
        );
        throw new HttpException(
          {
            statusCode: HttpStatus.SERVICE_UNAVAILABLE,
            error: 'Service Unavailable',
            message:
              'Authentication temporarily unavailable. Try again later.',
          },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }

      this.logger.warn(
        'Auth rate limit skipped because Redis is unavailable (RATE_LIMIT_FAIL_OPEN=true)',
      );
    }

    return true;
  }

  private minuteBucket(): string {
    const now = new Date();
    const y = now.getUTCFullYear();
    const m = String(now.getUTCMonth() + 1).padStart(2, '0');
    const d = String(now.getUTCDate()).padStart(2, '0');
    const h = String(now.getUTCHours()).padStart(2, '0');
    const min = String(now.getUTCMinutes()).padStart(2, '0');
    return `${y}${m}${d}${h}${min}`;
  }
}
