import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiKey,
  Upstream,
  UpstreamAuthMethod,
  UpstreamStatus,
} from '@prisma/client';
import type { Request } from 'express';
import {
  SecretBoxError,
  decryptSecret,
  parseEncryptionKey,
} from '../../common/crypto/secret-box.util';
import { PrismaService } from '../../prisma/prisma.service';
import { GatewayEndpointPathError } from './gateway-endpoint-path.util';
import { buildUpstreamRequestHeaders, filterUpstreamResponseHeaders } from './proxy-headers.util';
import {
  ResponseTooLargeError,
  pinnedHttpRequest,
} from './pinned-http.util';
import {
  UnsafeUpstreamUrlError,
  joinUpstreamUrl,
  resolveAndValidateUpstreamUrl,
} from './ssrf.util';

export type GatewayProxyResult = {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
  upstreamId: string;
  upstreamSlug: string;
  latencyMs: number;
};

@Injectable()
export class GatewayService {
  private readonly logger = new Logger(GatewayService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async resolveActiveUpstream(
    projectId: string,
    slug: string,
  ): Promise<Upstream> {
    const upstream = await this.prisma.upstream.findFirst({
      where: {
        projectId,
        slug,
        status: UpstreamStatus.ACTIVE,
      },
    });
    if (!upstream) {
      throw new NotFoundException('Active upstream not found for this API key project');
    }
    return upstream;
  }

  async proxyRequest(
    apiKey: ApiKey,
    upstreamSlug: string,
    pathSuffix: string,
    request: Request,
  ): Promise<GatewayProxyResult> {
    const upstream = await this.resolveActiveUpstream(
      apiKey.projectId,
      upstreamSlug,
    );

    const allowLoopback =
      this.config.get<boolean>('gateway.allowLoopback') === true;
    const maxResponseBytes =
      this.config.get<number>('gateway.maxBodyBytes') ?? 1024 * 1024;

    let targetUrl: URL;
    let addresses;
    try {
      await resolveAndValidateUpstreamUrl(upstream.baseUrl, { allowLoopback });
      const query = request.url.includes('?')
        ? request.url.slice(request.url.indexOf('?') + 1)
        : '';
      const joined = joinUpstreamUrl(upstream.baseUrl, pathSuffix, query);
      const resolved = await resolveAndValidateUpstreamUrl(joined, {
        allowLoopback,
      });
      targetUrl = resolved.url;
      addresses = resolved.addresses;
    } catch (error) {
      if (error instanceof GatewayEndpointPathError) {
        throw new BadRequestException(
          'Unable to resolve gateway endpoint path',
        );
      }
      if (error instanceof UnsafeUpstreamUrlError) {
        this.logger.warn(
          `Blocked unsafe upstream for project=${apiKey.projectId} slug=${upstreamSlug}`,
        );
        throw new BadGatewayException('Upstream URL is not allowed');
      }
      throw error;
    }

    const method = request.method.toUpperCase();
    const configuredAuthorization =
      this.resolveConfiguredAuthorization(upstream);
    const headers = buildUpstreamRequestHeaders(request.headers, {
      configuredAuthorization,
    });
    const body = this.serializeBody(method, request);
    const timeoutMs = Math.min(
      Math.max(upstream.connectTimeoutMs, 100),
      60_000,
    );
    const startedAt = Date.now();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await pinnedHttpRequest(targetUrl, {
        method,
        headers,
        body,
        signal: controller.signal,
        addresses,
        maxResponseBytes,
        throwOnOversized: true,
      });

      return {
        status: response.statusCode,
        headers: filterUpstreamResponseHeaders(
          this.toFetchHeaders(response.headers),
        ),
        body: response.body,
        upstreamId: upstream.id,
        upstreamSlug: upstream.slug,
        latencyMs: Date.now() - startedAt,
      };
    } catch (error: unknown) {
      if (error instanceof ResponseTooLargeError) {
        throw new BadGatewayException('Upstream response too large');
      }
      if (this.isTimeoutError(error)) {
        throw new GatewayTimeoutException('Upstream request timed out');
      }
      this.logger.warn(
        `Upstream request failed for slug=${upstreamSlug}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      throw new ServiceUnavailableException('Upstream service unavailable');
    } finally {
      clearTimeout(timer);
    }
  }

  private toFetchHeaders(
    incoming: NodeJS.Dict<string | string[] | undefined>,
  ): Headers {
    const headers = new Headers();
    for (const [key, value] of Object.entries(incoming)) {
      if (value == null) continue;
      if (Array.isArray(value)) {
        for (const item of value) {
          headers.append(key, item);
        }
      } else {
        headers.set(key, value);
      }
    }
    return headers;
  }

  private isTimeoutError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const name = 'name' in error ? String((error as { name: unknown }).name) : '';
    const code = 'code' in error ? String((error as { code: unknown }).code) : '';
    const message =
      'message' in error ? String((error as { message: unknown }).message) : '';
    return (
      name === 'AbortError' ||
      name === 'TimeoutError' ||
      code === 'ABORT_ERR' ||
      /aborted|timeout/i.test(message)
    );
  }

  private serializeBody(
    method: string,
    request: Request,
  ): Buffer | string | undefined {
    if (method === 'GET' || method === 'HEAD') {
      return undefined;
    }
    const body: unknown = request.body;
    if (body == null || body === '') {
      return undefined;
    }
    if (Buffer.isBuffer(body)) {
      return body;
    }
    if (typeof body === 'string') {
      return body;
    }
    if (typeof body === 'object') {
      return JSON.stringify(body);
    }
    return undefined;
  }
}
