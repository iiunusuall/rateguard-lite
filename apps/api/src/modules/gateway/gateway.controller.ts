import {
  All,
  BadRequestException,
  Controller,
  HttpException,
  Param,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiKey, GatewayEventCategory } from '@prisma/client';
import { ApiKeyRateLimitGuard } from '../rate-limit/api-key-rate-limit.guard';
import { AnalyticsCollector } from '../analytics/analytics.collector';
import {
  GatewayEndpointPathError,
  canonicalizeEndpointPath,
  endpointPathToUpstreamSuffix,
  gatewayPathSuffixFromParam,
} from './gateway-endpoint-path.util';
import { GatewayService } from './gateway.service';

type RequestWithApiKey = Request & { apiKey?: ApiKey };

@ApiTags('gateway')
@Controller('v1/gateway')
export class GatewayController {
  constructor(
    private readonly gatewayService: GatewayService,
    private readonly analyticsCollector: AnalyticsCollector,
  ) {}

  @All(':upstreamSlug')
  @UseGuards(ApiKeyRateLimitGuard)
  @ApiOperation({
    summary: 'Proxy a request to a project upstream (root path)',
    description:
      'Authenticate with X-API-Key. Rate limits are enforced before the request is forwarded.',
  })
  @ApiHeader({ name: 'X-API-Key', required: true })
  proxyRoot(
    @Param('upstreamSlug') upstreamSlug: string,
    @Req() request: RequestWithApiKey,
    @Res() response: Response,
  ) {
    return this.forward(upstreamSlug, '', request, response);
  }

  @All(':upstreamSlug/*path')
  @UseGuards(ApiKeyRateLimitGuard)
  @ApiOperation({
    summary: 'Proxy a request to a project upstream (nested path)',
  })
  @ApiHeader({ name: 'X-API-Key', required: true })
  proxyNested(
    @Param('upstreamSlug') upstreamSlug: string,
    @Param('path') path: string | string[],
    @Req() request: RequestWithApiKey,
    @Res() response: Response,
  ) {
    const suffix = gatewayPathSuffixFromParam(path);
    return this.forward(upstreamSlug, suffix, request, response);
  }

  private async forward(
    upstreamSlug: string,
    pathSuffix: string,
    request: RequestWithApiKey,
    response: Response,
  ) {
    const apiKey = request.apiKey;
    if (!apiKey) {
      response.status(401).json({
        statusCode: 401,
        message: 'Invalid or missing API key',
      });
      return;
    }

    const startedAt = Date.now();
    // Same canonical path as ApiKeyRateLimitGuard ENDPOINT matching.
    let path: string;
    let forwardSuffix: string;
    try {
      path = canonicalizeEndpointPath(pathSuffix ? `/${pathSuffix}` : '/');
      forwardSuffix = endpointPathToUpstreamSuffix(path);
    } catch (error: unknown) {
      if (error instanceof GatewayEndpointPathError) {
        throw new BadRequestException(
          'Unable to resolve gateway endpoint path',
        );
      }
      throw error;
    }

    try {
      const result = await this.gatewayService.proxyRequest(
        apiKey,
        upstreamSlug,
        forwardSuffix,
        request,
      );

      this.analyticsCollector.record({
        projectId: apiKey.projectId,
        apiKeyId: apiKey.id,
        upstreamId: result.upstreamId,
        method: request.method,
        path,
        statusCode: result.status,
        category: this.analyticsCollector.categorizeProxiedStatus(
          result.status,
        ),
        latencyMs: result.latencyMs,
        rateLimited: false,
        upstreamSlug: result.upstreamSlug,
      });

      for (const [name, value] of Object.entries(result.headers)) {
        response.setHeader(name, value);
      }
      response.status(result.status).send(result.body);
    } catch (error: unknown) {
      const statusCode =
        error instanceof HttpException ? error.getStatus() : 500;
      const category =
        statusCode === 404
          ? GatewayEventCategory.GATEWAY_ERROR
          : this.analyticsCollector.categorizeStatus(statusCode);

      this.analyticsCollector.record({
        projectId: apiKey.projectId,
        apiKeyId: apiKey.id,
        method: request.method,
        path,
        statusCode,
        category,
        latencyMs: Date.now() - startedAt,
        rateLimited: false,
        upstreamSlug,
      });

      if (error instanceof HttpException) {
        const payload = error.getResponse();
        response
          .status(statusCode)
          .json(
            typeof payload === 'string'
              ? { statusCode, message: payload }
              : payload,
          );
        return;
      }

      response.status(500).json({
        statusCode: 500,
        message: 'Internal gateway error',
      });
    }
  }
}
