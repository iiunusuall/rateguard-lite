import { BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UpstreamStatus } from '@prisma/client';
import { UpstreamsService } from './upstreams.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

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
          metadata: null,
        }),
        update: jest.fn(),
        delete: jest.fn(),
        findMany: jest.fn(),
      },
    };
    audit = { write: jest.fn().mockResolvedValue({}) };
    const config = {
      get: jest.fn((key: string) => {
        if (key === 'gateway.allowLoopback') return true;
        return false;
      }),
    };
    service = new UpstreamsService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
      config as unknown as ConfigService,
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
      blocked.create('org-1', 'proj-1', 'user-1', {
        name: 'Internal',
        baseUrl: 'http://10.0.0.8',
      }),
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
      metadata: null,
    });
    const created = await service.create('org-1', 'proj-1', 'user-1', {
      name: 'Payments',
      baseUrl: 'http://127.0.0.1:9999',
    });
    expect(created.slug).toBe('payments');
    expect(prisma.upstream.create).toHaveBeenCalled();
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'UPSTREAM_CREATED' }),
    );
  });

  it('blocks slug collisions on update', async () => {
    prisma.upstream.findFirst
      .mockResolvedValueOnce({
        id: 'up-1',
        projectId: 'proj-1',
        slug: 'payments',
      })
      .mockResolvedValueOnce({ id: 'up-2' });

    await expect(
      service.update('org-1', 'proj-1', 'up-1', 'user-1', {
        slug: 'other',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
