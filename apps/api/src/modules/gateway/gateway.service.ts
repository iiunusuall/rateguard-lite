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
import {
  DEFAULT_GATEWAY_RETRY_POLICY,
  computeRetryDelayMs,
  shouldRetryAttempt,
} from './gateway-retry.util';
import {
  buildUpstreamRequestHeaders,
  filterUpstreamResponseHeaders,
} from './proxy-headers.util';
import { ResponseTooLargeError, pinnedHttpRequest } from './pinned-http.util';
import {
  UnsafeUpstreamUrlError,
  joinUpstreamUrl,
  resolveAndValidateUpstreamUrl,
} from './ssrf.util';
import { gatewayCircuitBreakers } from './upstream-circuit-breaker';

export type GatewayProxyResult = {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
  upstreamId: string;
  upstreamSlug: string;
  latencyMs: number;
};

export type RequestWithResolvedUpstream = Request & {
  resolvedUpstream?: Upstream;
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
      throw new NotFoundException(
        'Active upstream not found for this API key project',
      );
    }
    return upstream;
  }

  async proxyRequest(
    apiKey: ApiKey,
    upstreamSlug: string,
    pathSuffix: string,
    request: Request,
  ): Promise<GatewayProxyResult> {
    const attached = (request as RequestWithResolvedUpstream).resolvedUpstream;
    const upstream =
      attached &&
      attached.projectId === apiKey.projectId &&
      attached.slug === upstreamSlug &&
      attached.status === UpstreamStatus.ACTIVE
        ? attached
        : await this.resolveActiveUpstream(apiKey.projectId, upstreamSlug);

    this.assertCircuitNotOpen(upstream.id);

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
      clientIp: typeof request.ip === 'string' ? request.ip : undefined,
      forwardedProto:
        typeof request.protocol === 'string' ? request.protocol : undefined,
      forwardedHost:
        typeof request.hostname === 'string' ? request.hostname : undefined,
    });
    const body = this.serializeBody(method, request);
    const timeoutMs = Math.min(
      Math.max(upstream.connectTimeoutMs, 100),
      60_000,
    );
    const startedAt = Date.now();
    const policy = DEFAULT_GATEWAY_RETRY_POLICY;

    let attempt = 0;

    while (true) {
      this.assertCircuitAllows(upstream.id);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let probeSettled = false;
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

        const status = response.statusCode;
        if (
          shouldRetryAttempt({
            method,
            attempt,
            elapsedMs: Date.now() - startedAt,
            policy,
            kind: 'status',
            statusCode: status,
          })
        ) {
          gatewayCircuitBreakers.recordFailure(upstream.id);
          probeSettled = true;
          attempt += 1;
          await this.sleep(computeRetryDelayMs(attempt - 1, policy));
          continue;
        }

        if (status >= 500) {
          gatewayCircuitBreakers.recordFailure(upstream.id);
        } else {
          gatewayCircuitBreakers.recordSuccess(upstream.id);
        }
        probeSettled = true;

        return {
          status,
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
          gatewayCircuitBreakers.releaseProbe(upstream.id);
          probeSettled = true;
          throw new BadGatewayException('Upstream response too large');
        }

        gatewayCircuitBreakers.recordFailure(upstream.id);
        probeSettled = true;

        if (
          shouldRetryAttempt({
            method,
            attempt,
            elapsedMs: Date.now() - startedAt,
            policy,
            kind: 'transport',
          })
        ) {
          attempt += 1;
          await this.sleep(computeRetryDelayMs(attempt - 1, policy));
          continue;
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
        if (!probeSettled) {
          gatewayCircuitBreakers.releaseProbe(upstream.id);
        }
      }
    }
  }

  private assertCircuitNotOpen(upstreamId: string): void {
    if (gatewayCircuitBreakers.getState(upstreamId) !== 'OPEN') {
      return;
    }
    this.throwCircuitOpen(upstreamId);
  }

  private assertCircuitAllows(upstreamId: string): void {
    if (gatewayCircuitBreakers.tryAcquire(upstreamId)) {
      return;
    }
    this.throwCircuitOpen(upstreamId);
  }

  private throwCircuitOpen(upstreamId: string): never {
    const retryAfter = gatewayCircuitBreakers.retryAfterSeconds(upstreamId);
    throw new ServiceUnavailableException({
      statusCode: 503,
      message: 'Upstream circuit open',
      error: 'Service Unavailable',
      retryAfter,
    });
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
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
    const record = error as Record<string, unknown>;
    const name = 'name' in record ? String(record.name) : '';
    const code = 'code' in record ? String(record.code) : '';
    const message = 'message' in record ? String(record.message) : '';
    return (
      name === 'AbortError' ||
      name === 'TimeoutError' ||
      code === 'ABORT_ERR' ||
      /aborted|timeout/i.test(message)
    );
  }

  /**
   * Decrypt upstream Bearer credential for the outbound request only.
   * Never logs or returns the plaintext. Caller Authorization is ignored.
   */
  private resolveConfiguredAuthorization(
    upstream: Upstream,
  ): string | undefined {
    if (
      upstream.authMethod !== UpstreamAuthMethod.BEARER ||
      !upstream.authSecretEnc
    ) {
      return undefined;
    }
    try {
      const key = parseEncryptionKey(this.config.get<string>('encryption.key'));
      const token = decryptSecret(upstream.authSecretEnc, key).trim();
      if (!token) {
        throw new BadGatewayException(
          'Upstream authentication is misconfigured',
        );
      }
      return `Bearer ${token.replace(/^Bearer\s+/i, '')}`;
    } catch (error) {
      if (error instanceof BadGatewayException) {
        throw error;
      }
      this.logger.warn(
        `Unable to decrypt upstream auth for slug=${upstream.slug}: ${
          error instanceof SecretBoxError ? error.message : 'decrypt_failed'
        }`,
      );
      throw new BadGatewayException('Upstream authentication is unavailable');
    }
  }

  private serializeBody(
    method: string,
    request: Request,
  ): Buffer | string | undefined {
    if (method === 'GET' || method === 'HEAD') {
      return undefined;
    }
    const rawBody = (request as Request & { rawBody?: unknown }).rawBody;
    const body: unknown = Buffer.isBuffer(rawBody) ? rawBody : request.body;
    if (body == null || body === '') {
      return undefined;
    }
    if (Buffer.isBuffer(body)) {
      return body.length === 0 ? undefined : body;
    }
    if (typeof body === 'string') {
      return body;
    }
    // Parsed objects are a last-resort fallback for tests that skip raw capture.
    // Production gateway routes supply the original Buffer, so Content-Type
    // and bytes stay aligned with the inbound request.
    if (typeof body === 'object') {
      return JSON.stringify(body);
    }
    return undefined;
  }
}
