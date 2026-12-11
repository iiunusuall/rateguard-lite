import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  OrgRole,
  UpstreamAuthMethod,
  UpstreamHealthStatus,
  UpstreamStatus,
} from '@prisma/client';
import { UpstreamsService } from './upstreams.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  encryptSecret,
  parseEncryptionKey,
} from '../../common/crypto/secret-box.util';

const TEST_KEY_HEX =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('UpstreamsService', () => {
  let service: UpstreamsService;
  let prisma: {
    project: { findFirst: jest.Mock };
    upstream: {
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
      findMany: jest.Mock;
    };
  };
  let audit: { write: jest.Mock };
  let configGet: jest.Mock;

  beforeEach(() => {
    prisma = {
      project: {
        findFirst: jest.fn().mockResolvedValue({ id: 'proj-1' }),
      },
      upstream: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'up-1',
          projectId: 'proj-1',
          name: 'Payments',
          slug: 'payments',
          baseUrl: 'https://api.example.com',
          status: UpstreamStatus.ACTIVE,
          connectTimeoutMs: 10000,
          authMethod: UpstreamAuthMethod.NONE,
          authSecretEnc: null,
          authSecretHint: null,
          healthStatus: UpstreamHealthStatus.UNKNOWN,
          lastHealthCheckAt: null,
          lastHealthSuccessAt: null,
          lastHealthFailureAt: null,
          lastHealthLatencyMs: null,
          lastHealthStatusCode: null,
          lastHealthError: null,
          metadata: null,
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        }),
        update: jest.fn(),
        delete: jest.fn(),
        findMany: jest.fn(),
      },
    };
    audit = { write: jest.fn().mockResolvedValue({}) };
    configGet = jest.fn((key: string) => {
      if (key === 'gateway.allowLoopback') return true;
      if (key === 'encryption.key') return TEST_KEY_HEX;
      return undefined;
    });
    service = new UpstreamsService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
      { get: configGet } as unknown as ConfigService,
    );
  });

  it('rejects private upstream URLs', async () => {
    const blocked = new UpstreamsService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
      {
        get: jest.fn().mockReturnValue(false),
      } as unknown as ConfigService,
    );
    await expect(
      blocked.create(
        'org-1',
        'proj-1',
        'user-1',
        {
          name: 'Internal',
          baseUrl: 'http://10.0.0.8',
        },
        OrgRole.OWNER,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates a loopback upstream when allowed and writes audit', async () => {
    prisma.upstream.create.mockResolvedValue({
      id: 'up-1',
      projectId: 'proj-1',
      name: 'Payments',
      slug: 'payments',
      baseUrl: 'http://127.0.0.1:9999',
      status: UpstreamStatus.ACTIVE,
      connectTimeoutMs: 10000,
      authMethod: UpstreamAuthMethod.NONE,
      authSecretEnc: null,
      authSecretHint: null,
      healthStatus: UpstreamHealthStatus.UNKNOWN,
      lastHealthCheckAt: null,
      lastHealthSuccessAt: null,
      lastHealthFailureAt: null,
      lastHealthLatencyMs: null,
      lastHealthStatusCode: null,
      lastHealthError: null,
      metadata: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    const created = await service.create(
      'org-1',
      'proj-1',
      'user-1',
      {
        name: 'Payments',
        baseUrl: 'http://127.0.0.1:9999',
      },
      OrgRole.OWNER,
    );
    expect(created.slug).toBe('payments');
    expect(created.authConfigured).toBe(false);
    expect(created).not.toHaveProperty('authSecretEnc');
    expect(prisma.upstream.create).toHaveBeenCalled();
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'UPSTREAM_CREATED' }),
    );
  });

  it('encrypts bearer tokens and never returns plaintext or ciphertext', async () => {
    prisma.upstream.create.mockImplementation(async ({ data }) => ({
      id: 'up-1',
      projectId: 'proj-1',
      name: data.name,
      slug: data.slug,
      baseUrl: data.baseUrl,
      status: UpstreamStatus.ACTIVE,
      connectTimeoutMs: data.connectTimeoutMs,
      authMethod: data.authMethod,
      authSecretEnc: data.authSecretEnc,
      authSecretHint: data.authSecretHint,
      healthStatus: UpstreamHealthStatus.UNKNOWN,
      lastHealthCheckAt: null,
      lastHealthSuccessAt: null,
      lastHealthFailureAt: null,
      lastHealthLatencyMs: null,
      lastHealthStatusCode: null,
      lastHealthError: null,
      metadata: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }));

    const created = await service.create(
      'org-1',
      'proj-1',
      'user-1',
      {
        name: 'Secure',
        baseUrl: 'http://127.0.0.1:9999',
        bearerToken: 'super-secret-token-value',
      },
      OrgRole.ADMIN,
    );

    expect(created.authMethod).toBe(UpstreamAuthMethod.BEARER);
    expect(created.authConfigured).toBe(true);
    expect(created.authSecretHint).toBe('alue');
    expect(JSON.stringify(created)).not.toContain('super-secret-token-value');
    expect(created).not.toHaveProperty('authSecretEnc');

    const createData = prisma.upstream.create.mock.calls[0][0].data;
    expect(createData.authSecretEnc).toMatch(/^v1\./);
    expect(createData.authSecretEnc).not.toContain('super-secret-token-value');
  });

  it('forbids members from configuring upstream auth', async () => {
    await expect(
      service.create(
        'org-1',
        'proj-1',
        'user-1',
        {
          name: 'Secure',
          baseUrl: 'http://127.0.0.1:9999',
          bearerToken: 'member-cannot-set-this',
        },
        OrgRole.MEMBER,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('requires ENCRYPTION_KEY before storing bearer auth', async () => {
    configGet.mockImplementation((key: string) => {
      if (key === 'gateway.allowLoopback') return true;
      return undefined;
    });
    await expect(
      service.create(
        'org-1',
        'proj-1',
        'user-1',
        {
          name: 'Secure',
          baseUrl: 'http://127.0.0.1:9999',
          bearerToken: 'needs-encryption-key',
        },
        OrgRole.OWNER,
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('clears bearer auth without leaking prior secrets', async () => {
    const key = parseEncryptionKey(TEST_KEY_HEX);
    const enc = encryptSecret('old-token-value', key);
    prisma.upstream.findFirst.mockResolvedValue({
      id: 'up-1',
      projectId: 'proj-1',
      name: 'Payments',
      slug: 'payments',
      baseUrl: 'https://api.example.com',
      status: UpstreamStatus.ACTIVE,
      connectTimeoutMs: 10000,
      authMethod: UpstreamAuthMethod.BEARER,
      authSecretEnc: enc,
      authSecretHint: 'alue',
      metadata: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    prisma.upstream.update.mockResolvedValue({
      id: 'up-1',
      projectId: 'proj-1',
      name: 'Payments',
      slug: 'payments',
      baseUrl: 'https://api.example.com',
      status: UpstreamStatus.ACTIVE,
      connectTimeoutMs: 10000,
      authMethod: UpstreamAuthMethod.NONE,
      authSecretEnc: null,
      authSecretHint: null,
      metadata: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    });

    const updated = await service.update(
      'org-1',
      'proj-1',
      'up-1',
      'user-1',
      { clearBearerAuth: true },
      OrgRole.OWNER,
    );
    expect(updated.authConfigured).toBe(false);
    expect(updated.authMethod).toBe(UpstreamAuthMethod.NONE);
    expect(prisma.upstream.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          authMethod: UpstreamAuthMethod.NONE,
          authSecretEnc: null,
          authSecretHint: null,
        }),
      }),
    );
  });

  it('blocks slug collisions on update', async () => {
    prisma.upstream.findFirst
      .mockResolvedValueOnce({
        id: 'up-1',
        projectId: 'proj-1',
        slug: 'payments',
        authMethod: UpstreamAuthMethod.NONE,
        authSecretEnc: null,
        authSecretHint: null,
        name: 'Payments',
        baseUrl: 'https://api.example.com',
        status: UpstreamStatus.ACTIVE,
        connectTimeoutMs: 10000,
        metadata: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .mockResolvedValueOnce({ id: 'up-2' });

    await expect(
      service.update(
        'org-1',
        'proj-1',
        'up-1',
        'user-1',
        {
          slug: 'other',
        },
        OrgRole.OWNER,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
