import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ApiKey, ApiKeyStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateApiKeyDto } from './dto/create-api-key.dto';
import { UpdateApiKeyDto } from './dto/update-api-key.dto';
import { generateRawApiKey, hashApiKey } from './api-key.util';

type PublicApiKey = Omit<ApiKey, 'keyHash'>;

const LAST_USED_THROTTLE_MS = 60_000;

@Injectable()
export class ApiKeysService {
  private readonly logger = new Logger(ApiKeysService.name);

  constructor(private readonly prisma: PrismaService) {}


  async create(userId: string, dto: CreateApiKeyDto) {
    const { rawKey, keyPrefix } = generateRawApiKey();
    const keyHash = hashApiKey(rawKey);

    const apiKey = await this.prisma.apiKey.create({
      data: {
        userId,
        name: dto.name,
        keyPrefix,
        keyHash,
        requestsPerMinute: dto.requestsPerMinute ?? 60,
        requestsPerDay: dto.requestsPerDay ?? 10000,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
      },
    });

    await this.writeAudit(apiKey.id, 'CREATED', { name: apiKey.name });

    return {
      ...this.toPublic(apiKey),
      rawKey,
    };
  }

  async list(userId: string): Promise<PublicApiKey[]> {
    const keys = await this.prisma.apiKey.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return keys.map((key) => this.toPublic(key));
  }

  async getOwned(userId: string, id: string): Promise<PublicApiKey> {
    const apiKey = await this.findOwnedOrFail(userId, id);
    return this.toPublic(apiKey);
  }

  async update(userId: string, id: string, dto: UpdateApiKeyDto) {
    await this.findOwnedOrFail(userId, id);
    const updated = await this.prisma.apiKey.update({
      where: { id },
      data: {
        name: dto.name,
        requestsPerMinute: dto.requestsPerMinute,
        requestsPerDay: dto.requestsPerDay,
      },
    });
    return this.toPublic(updated);
  }

  async revoke(userId: string, id: string) {
    const apiKey = await this.findOwnedOrFail(userId, id);
    if (apiKey.status === ApiKeyStatus.REVOKED) {
      return this.toPublic(apiKey);
    }

    const revoked = await this.prisma.apiKey.update({
      where: { id },
      data: {
        status: ApiKeyStatus.REVOKED,
        revokedAt: new Date(),
      },
    });

    await this.writeAudit(id, 'REVOKED');
    return this.toPublic(revoked);
  }

  async rotate(userId: string, id: string) {
    await this.findOwnedOrFail(userId, id);

    const { rawKey, keyPrefix } = generateRawApiKey();
    const keyHash = hashApiKey(rawKey);

    const rotated = await this.prisma.apiKey.update({
      where: { id },
      data: {
        keyPrefix,
        keyHash,
        status: ApiKeyStatus.ACTIVE,
        revokedAt: null,
      },
    });

    await this.writeAudit(id, 'ROTATED');

    return {
      ...this.toPublic(rotated),
      rawKey,
    };
  }

  async findActiveByRawKey(rawKey: string): Promise<ApiKey | null> {
    const keyHash = hashApiKey(rawKey);
    const apiKey = await this.prisma.apiKey.findUnique({ where: { keyHash } });
    if (!apiKey) {
      return null;
    }
    if (apiKey.status !== ApiKeyStatus.ACTIVE) {
      return null;
    }
    if (apiKey.expiresAt && apiKey.expiresAt.getTime() < Date.now()) {
      return null;
    }
    return apiKey;
  }

  /**
   * Throttled lastUsedAt write (at most once per 60s) to reduce Postgres load.
   * Fire-and-forget so rate-limited requests are not blocked by the UPDATE.
   */
  touchLastUsed(apiKey: ApiKey): void {
    const now = Date.now();
    if (
      apiKey.lastUsedAt &&
      now - apiKey.lastUsedAt.getTime() < LAST_USED_THROTTLE_MS
    ) {
      return;
    }

    void this.prisma.apiKey
      .update({
        where: { id: apiKey.id },
        data: { lastUsedAt: new Date(now) },
      })
      .then(() => {
        apiKey.lastUsedAt = new Date(now);
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Failed to update lastUsedAt: ${message}`);
      });
  }

  async findOwnedEntity(userId: string, id: string): Promise<ApiKey> {
    return this.findOwnedOrFail(userId, id);
  }

  private async findOwnedOrFail(userId: string, id: string): Promise<ApiKey> {
    const apiKey = await this.prisma.apiKey.findUnique({ where: { id } });
    if (!apiKey) {
      throw new NotFoundException('API key not found');
    }
    if (apiKey.userId !== userId) {
      throw new ForbiddenException('You do not own this API key');
    }
    return apiKey;
  }

  private toPublic(apiKey: ApiKey): PublicApiKey {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { keyHash, ...rest } = apiKey;
    return rest;
  }

  private async writeAudit(
    apiKeyId: string,
    action: string,
    metadata?: Prisma.InputJsonValue,
  ): Promise<void> {
    await this.prisma.apiKeyAuditLog.create({
      data: {
        apiKeyId,
        action,
        metadata,
      },
    });
  }
}
