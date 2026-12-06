import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { ApiKey } from '@prisma/client';
import { ApiKeyRateLimitGuard } from '../rate-limit/api-key-rate-limit.guard';

type RequestWithApiKey = Request & { apiKey?: ApiKey };

@Controller('v1/protected')
export class ProtectedController {
  @Get('ping')
  @UseGuards(ApiKeyRateLimitGuard)
  ping(@Req() request: RequestWithApiKey) {
    return {
      ok: true,
      message: 'pong',
      apiKeyId: request.apiKey?.id,
      keyPrefix: request.apiKey?.keyPrefix,
      timestamp: new Date().toISOString(),
    };
  }
}
