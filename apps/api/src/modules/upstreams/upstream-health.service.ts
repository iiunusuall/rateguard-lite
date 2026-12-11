import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Upstream,
  UpstreamAuthMethod,
  UpstreamHealthStatus,
} from '@prisma/client';
import {
  SecretBoxError,
  decryptSecret,
  parseEncryptionKey,
} from '../../common/crypto/secret-box.util';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ResponseTooLargeError,
  pinnedHttpRequest,
} from '../gateway/pinned-http.util';
import {
  UnsafeUpstreamUrlError,
  resolveAndValidateUpstreamUrl,
} from '../gateway/ssrf.util';

const HEALTH_MAX_BODY_BYTES = 8 * 1024;
const HEALTH_MIN_INTERVAL_MS = 3_000;
const inFlightChecks = new Set<string>();

export type UpstreamHealthProbeResult = {
  healthStatus: UpstreamHealthStatus;
  lastHealthCheckAt: Date;
  lastHealthSuccessAt: Date | null;
  lastHealthFailureAt: Date | null;
  lastHealthLatencyMs: number | null;
  lastHealthStatusCode: number | null;
  lastHealthError: string | null;
};

@Injectable()
export class UpstreamHealthService {
  private readonly logger = new Logger(UpstreamHealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async probe(
    orgId: string,
    projectId: string,
    upstreamId: string,
  ): Promise<UpstreamHealthProbeResult> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId: orgId },
      select: { id: true },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const upstream = await this.prisma.upstream.findFirst({
      where: { id: upstreamId, projectId },
    });
    if (!upstream) {
      throw new NotFoundException('Upstream not found');
    }

    if (inFlightChecks.has(upstream.id)) {
      throw new ConflictException(
        'A health check is already running for this upstream',
      );
    }

    if (
      upstream.lastHealthCheckAt &&
      Date.now() - upstream.lastHealthCheckAt.getTime() < HEALTH_MIN_INTERVAL_MS
    ) {
      throw new ConflictException(
        'Health checks are limited to once every few seconds per upstream',
      );
    }

    inFlightChecks.add(upstream.id);
    try {
      const result = await this.executeProbe(upstream);
      const updated = await this.prisma.upstream.update({
        where: { id: upstream.id },
        data: {
          healthStatus: result.healthStatus,
          lastHealthCheckAt: result.lastHealthCheckAt,
          lastHealthSuccessAt: result.lastHealthSuccessAt,
          lastHealthFailureAt: result.lastHealthFailureAt,
          lastHealthLatencyMs: result.lastHealthLatencyMs,
          lastHealthStatusCode: result.lastHealthStatusCode,
          lastHealthError: result.lastHealthError,
        },
      });
      return {
        healthStatus: updated.healthStatus,
        lastHealthCheckAt: updated.lastHealthCheckAt!,
        lastHealthSuccessAt: updated.lastHealthSuccessAt,
        lastHealthFailureAt: updated.lastHealthFailureAt,
        lastHealthLatencyMs: updated.lastHealthLatencyMs,
        lastHealthStatusCode: updated.lastHealthStatusCode,
        lastHealthError: updated.lastHealthError,
      };
    } finally {
      inFlightChecks.delete(upstream.id);
    }
  }

  /** Test-only: clear in-flight locks between cases. */
  static resetInFlightForTests() {
    inFlightChecks.clear();
  }

  private async executeProbe(
    upstream: Upstream,
  ): Promise<UpstreamHealthProbeResult> {
    const checkedAt = new Date();
    const allowLoopback =
      this.config.get<boolean>('gateway.allowLoopback') === true;
    const timeoutMs = Math.min(
      Math.max(upstream.connectTimeoutMs, 100),
      10_000,
    );

    let targetUrl: URL;
    let addresses;
    try {
      const resolved = await resolveAndValidateUpstreamUrl(upstream.baseUrl, {
        allowLoopback,
      });
      targetUrl = resolved.url;
      addresses = resolved.addresses;
    } catch (error) {
      if (error instanceof UnsafeUpstreamUrlError) {
        return this.failure(
          checkedAt,
          null,
          null,
          'Upstream URL is not allowed',
        );
      }
      return this.failure(
        checkedAt,
        null,
        null,
        'Upstream URL validation failed',
      );
    }

    const headers: Record<string, string> = {
      accept: 'application/json, text/plain, */*',
      'user-agent': 'RateGuard-Lite-HealthCheck/1.0',
    };
    const auth = this.resolveAuthorizationHeader(upstream);
    if (auth) {
      headers.authorization = auth;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const startedAt = Date.now();

    try {
      const response = await pinnedHttpRequest(targetUrl, {
        method: 'GET',
        headers,
        signal: controller.signal,
        addresses,
        maxResponseBytes: HEALTH_MAX_BODY_BYTES,
        throwOnOversized: false,
      });
      const latencyMs = Date.now() - startedAt;
      const statusCode = response.statusCode;

      if (statusCode >= 200 && statusCode < 400) {
        return {
          healthStatus: UpstreamHealthStatus.HEALTHY,
          lastHealthCheckAt: checkedAt,
          lastHealthSuccessAt: checkedAt,
          // Preserve prior failure timestamp; clear only the error message.
          lastHealthFailureAt: upstream.lastHealthFailureAt,
          lastHealthLatencyMs: latencyMs,
          lastHealthStatusCode: statusCode,
          lastHealthError: null,
        };
      }

      return this.failure(
        checkedAt,
        latencyMs,
        statusCode,
        `Upstream returned HTTP ${statusCode}`,
      );
    } catch (error: unknown) {
      const latencyMs = Date.now() - startedAt;
      if (error instanceof ResponseTooLargeError) {
        // Reachable but oversized — still treat as healthy reachability signal.
        return {
          healthStatus: UpstreamHealthStatus.HEALTHY,
          lastHealthCheckAt: checkedAt,
          lastHealthSuccessAt: checkedAt,
          lastHealthFailureAt: upstream.lastHealthFailureAt,
          lastHealthLatencyMs: latencyMs,
          lastHealthStatusCode: null,
          lastHealthError: null,
        };
      }
      if (this.isTimeoutError(error)) {
        return this.failure(
          checkedAt,
          latencyMs,
          null,
          'Upstream health check timed out',
        );
      }
      this.logger.warn(
        `Upstream health probe failed for slug=${upstream.slug}: ${
          error instanceof Error ? error.message : 'unknown_error'
        }`,
      );
      return this.failure(
        checkedAt,
        latencyMs,
        null,
        'Upstream health check failed',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private failure(
    checkedAt: Date,
    latencyMs: number | null,
    statusCode: number | null,
    reason: string,
  ): UpstreamHealthProbeResult {
    return {
      healthStatus: UpstreamHealthStatus.UNHEALTHY,
      lastHealthCheckAt: checkedAt,
      lastHealthSuccessAt: null,
      lastHealthFailureAt: checkedAt,
      lastHealthLatencyMs: latencyMs,
      lastHealthStatusCode: statusCode,
      lastHealthError: reason.slice(0, 240),
    };
  }

  private resolveAuthorizationHeader(upstream: Upstream): string | undefined {
    if (
      upstream.authMethod !== UpstreamAuthMethod.BEARER ||
      !upstream.authSecretEnc
    ) {
      return undefined;
    }
    try {
      const key = parseEncryptionKey(this.config.get<string>('encryption.key'));
      const token = decryptSecret(upstream.authSecretEnc, key).trim();
      if (!token) return undefined;
      return `Bearer ${token.replace(/^Bearer\s+/i, '')}`;
    } catch (error) {
      if (
        error instanceof SecretBoxError ||
        error instanceof BadRequestException
      ) {
        return undefined;
      }
      return undefined;
    }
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
}
