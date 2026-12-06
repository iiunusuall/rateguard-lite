import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ApiKey } from '@prisma/client';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { RateLimitService } from './rate-limit.service';

type RequestWithApiKey = Request & { apiKey?: ApiKey };

@Injectable()
export class ApiKeyRateLimitGuard implements CanActivate {
  constructor(
    private readonly apiKeysService: ApiKeysService,
    private readonly rateLimitService: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<RequestWithApiKey>();
    const response = http.getResponse<Response>();

    const rawKey = this.extractApiKey(request);
    if (!rawKey) {
      throw new UnauthorizedException('Missing X-API-Key header');
    }

    const apiKey = await this.apiKeysService.findActiveByRawKey(rawKey);
    if (!apiKey) {
      throw new UnauthorizedException('Invalid or revoked API key');
    }

    const decision = await this.rateLimitService.consume(apiKey);

    response.setHeader(
      'X-RateLimit-Limit-Minute',
      String(decision.minuteLimit),
    );
    response.setHeader(
      'X-RateLimit-Remaining-Minute',
      String(decision.minuteRemaining),
    );
    response.setHeader('X-RateLimit-Limit-Day', String(decision.dayLimit));
    response.setHeader(
      'X-RateLimit-Remaining-Day',
      String(decision.dayRemaining),
    );

    if (!decision.allowed) {
      if (decision.retryAfterSeconds) {
        response.setHeader('Retry-After', String(decision.retryAfterSeconds));
      }
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          error: 'Too Many Requests',
          message: 'Rate limit exceeded',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    request.apiKey = apiKey;
    this.apiKeysService.touchLastUsed(apiKey);
    return true;
  }

  private extractApiKey(request: Request): string | null {
    const header = request.header('x-api-key');
    if (!header || !header.trim()) {
      return null;
    }
    return header.trim();
  }
}
