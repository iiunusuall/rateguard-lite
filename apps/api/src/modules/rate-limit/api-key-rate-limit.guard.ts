import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ApiKey, GatewayEventCategory, UpstreamStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { AnalyticsCollector } from '../analytics/analytics.collector';
import {
  GatewayEndpointPathError,
  resolveEndpointPathForRequest,
} from '../gateway/gateway-endpoint-path.util';
import type { RequestWithResolvedUpstream } from '../gateway/gateway.service';
import { RateLimitService } from './rate-limit.service';
import { applyRateLimitHeaders } from './rate-limit-headers.util';

type RequestWithApiKey = RequestWithResolvedUpstream & { apiKey?: ApiKey };

@Injectable()
export class ApiKeyRateLimitGuard implements CanActivate {
  constructor(
    private readonly apiKeysService: ApiKeysService,
    private readonly rateLimitService: RateLimitService,
    private readonly analyticsCollector: AnalyticsCollector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<RequestWithApiKey>();
    const response = http.getResponse<Response>();

    const rawKey = this.extractApiKey(request);
    if (!rawKey) {
      throw new UnauthorizedException('Missing X-API-Key header');
    }

    const endpointPath = this.resolveEndpointPath(request);

    const apiKey = await this.apiKeysService.findActiveByRawKey(rawKey);
    if (!apiKey) {
      const known = await this.apiKeysService.findByRawKey(rawKey);
      if (known) {
        this.analyticsCollector.record({
          projectId: known.projectId,
          apiKeyId: known.id,
          method: request.method,
          path: endpointPath,
          statusCode: HttpStatus.UNAUTHORIZED,
          category: GatewayEventCategory.CLIENT_AUTH,
          rateLimited: false,
        });
      }
      throw new UnauthorizedException('Invalid or revoked API key');
    }

    const gatewaySlug = this.gatewayUpstreamSlug(request);
    if (gatewaySlug) {
      const upstream = await this.prisma.upstream.findFirst({
        where: {
          projectId: apiKey.projectId,
          slug: gatewaySlug,
          status: UpstreamStatus.ACTIVE,
        },
      });
      if (!upstream) {
        // Missing/inactive upstreams must not consume quota. The controller
        // still returns 404 after authentication succeeds.
        request.apiKey = apiKey;
        this.apiKeysService.touchLastUsed(apiKey);
        return true;
      }
      request.resolvedUpstream = upstream;
    }

    let decision;
    try {
      decision = await this.rateLimitService.consume(apiKey, {
        method: request.method,
        path: endpointPath,
        clientIp: request.ip || request.socket.remoteAddress || null,
      });
    } catch (error: unknown) {
      if (error instanceof ServiceUnavailableException) {
        // Infrastructure failure (503), not a policy denial (429).
        // Recording is best-effort and must not change the fail-closed decision.
        // Analytics writes go to PostgreSQL, not Redis.
        try {
          this.analyticsCollector.record({
            projectId: apiKey.projectId,
            apiKeyId: apiKey.id,
            method: request.method,
            path: endpointPath,
            statusCode: HttpStatus.SERVICE_UNAVAILABLE,
            category: GatewayEventCategory.GATEWAY_ERROR,
            rateLimited: false,
          });
        } catch {
          // Swallow recorder bugs; the 503 still stands.
        }
        throw error;
      }
      throw error;
    }

    applyRateLimitHeaders(response, decision);

    if (!decision.allowed) {
      this.analyticsCollector.record({
        projectId: apiKey.projectId,
        apiKeyId: apiKey.id,
        method: request.method,
        path: endpointPath,
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        category: GatewayEventCategory.RATE_LIMITED,
        rateLimited: true,
      });
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          error: 'Too Many Requests',
          message: 'Rate limit exceeded',
          deniedBy: decision.deniedBy,
          deniedWindowId: decision.deniedWindowId,
          policyId: decision.policyId,
          source: decision.source,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    request.apiKey = apiKey;
    this.apiKeysService.touchLastUsed(apiKey);
    return true;
  }

  private gatewayUpstreamSlug(request: Request): string | null {
    const path = request.path || '';
    if (path !== '/v1/gateway' && !path.startsWith('/v1/gateway/')) {
      return null;
    }
    const slug = request.params?.upstreamSlug;
    return typeof slug === 'string' && slug.trim() ? slug.trim() : null;
  }

  private extractApiKey(request: Request): string | null {
    const header = request.header('x-api-key');
    if (!header || !header.trim()) {
      return null;
    }
    return header.trim();
  }

  /**
   * Canonical endpoint path for rate-limit ENDPOINT rules and analytics.
   * Gateway requests use the proxied suffix (not `/v1/gateway/:slug/...`).
   */
  private resolveEndpointPath(request: Request): string {
    try {
      return resolveEndpointPathForRequest({
        requestPath: request.path,
        upstreamSlug: request.params?.upstreamSlug,
        pathParam: request.params?.path,
      });
    } catch (error: unknown) {
      if (error instanceof GatewayEndpointPathError) {
        throw new BadRequestException(
          'Unable to resolve gateway endpoint path',
        );
      }
      throw error;
    }
  }
}
