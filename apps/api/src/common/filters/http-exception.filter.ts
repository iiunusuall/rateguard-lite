import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let error = 'Internal Server Error';
    let rateLimitDetails: Record<string, string> | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (typeof body === 'object' && body !== null) {
        const payload = body as Record<string, unknown>;
        message = (payload.message as string | string[]) ?? message;
        error = (payload.error as string) ?? exception.name;
        if (status === HttpStatus.TOO_MANY_REQUESTS) {
          rateLimitDetails = pickRateLimitDetails(payload);
        }
      }
    } else if (exception instanceof Error) {
      this.logger.error(exception.message, exception.stack);
    }

    response.status(status).json({
      statusCode: status,
      error,
      message,
      ...rateLimitDetails,
      path: request.url,
      timestamp: new Date().toISOString(),
    });
  }
}

const RATE_LIMIT_DETAIL_KEYS = [
  'deniedBy',
  'deniedWindowId',
  'policyId',
  'source',
] as const;

/** Keep the rate-limit reason. Drop every other exception field. */
function pickRateLimitDetails(
  payload: Record<string, unknown>,
): Record<string, string> | undefined {
  const details: Record<string, string> = {};
  for (const key of RATE_LIMIT_DETAIL_KEYS) {
    const value = payload[key];
    if (typeof value === 'string' && value.length > 0 && value.length <= 128) {
      details[key] = value;
    }
  }
  return Object.keys(details).length > 0 ? details : undefined;
}
