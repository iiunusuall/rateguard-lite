import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { WebhooksService } from './webhooks.service';
import { resetWebhookSchemaCacheForTests } from './webhook-schema';

describe('WebhooksService', () => {
  const key = Buffer.alloc(32, 3).toString('base64');

  beforeEach(() => {
    resetWebhookSchemaCacheForTests();
  });

  function buildService(overrides: {
    prisma?: Record<string, unknown>;
    delivery?: { deliverOnceForTest: jest.Mock };
  } = {}) {
    const prisma = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
      project: {
        findFirst: jest.fn().mockResolvedValue({ id: 'proj' }),
      },
      projectWebhook: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'wh1',
          projectId: 'proj',
          url: 'https://example.com/hook',
          status: 'ACTIVE',
          eventCategories: ['RATE_LIMITED'],
          signingSecretEnc: 'v1.x.y.z',
          signingSecretHint: 'abcd',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        }),
        update: jest.fn(),
        delete: jest.fn(),
      },
      ...overrides.prisma,
    };
    const audit = { write: jest.fn().mockResolvedValue(undefined) };
    const delivery = overrides.delivery ?? {
      deliverOnceForTest: jest.fn().mockResolvedValue({
        ok: true,
        statusCode: 200,
      }),
    };
    const config = {
      get: (path: string) => {
        if (path === 'encryption.key') return key;
        if (path === 'gateway.allowLoopback') return false;
        return undefined;
      },
    };
    return {
      service: new WebhooksService(
        prisma as never,
        config as never,
        audit as never,
        delivery as never,
      ),
      prisma,
      audit,
      delivery,
    };
  }

  it('requires ENCRYPTION_KEY before creating a webhook', async () => {
    const { service } = buildService();
    (service as unknown as { config: { get: () => undefined } }).config = {
      get: () => undefined,
    };
    // rebuild with missing key
    const prisma = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
      project: { findFirst: jest.fn().mockResolvedValue({ id: 'proj' }) },
      projectWebhook: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const broken = new WebhooksService(
      prisma as never,
      { get: () => undefined } as never,
      { write: jest.fn() } as never,
      { deliverOnceForTest: jest.fn() } as never,
    );
    await expect(
      broken.upsert('org', 'proj', 'user', {
        url: 'https://example.com/hook',
        eventCategories: ['RATE_LIMITED'],
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('rejects private webhook destinations', async () => {
    const { service } = buildService();
    await expect(
      service.upsert('org', 'proj', 'user', {
        url: 'https://10.0.0.8/hook',
        eventCategories: ['RATE_LIMITED'],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns signing secret only on first create and redacts list DTO', async () => {
    const { service, prisma, audit } = buildService();
    // Bypass SSRF DNS by stubbing assert via allowLoopback + public-looking host mocked
    // Use a hostname that resolves publicly in CI may flake; stub at service level instead:
    jest
      .spyOn(service as never, 'assertSafeHttpsUrl' as never)
      .mockResolvedValue(undefined as never);

    const created = await service.upsert('org', 'proj', 'user', {
      url: 'https://hooks.example.com/rateguard',
      eventCategories: ['RATE_LIMITED', 'UPSTREAM_ERROR'],
      enabled: true,
    });
    expect(created).toHaveProperty('signingSecret');
    expect(String((created as { signingSecret: string }).signingSecret)).toMatch(
      /^whsec_/,
    );
    expect(JSON.stringify(created)).not.toContain('signingSecretEnc');
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'WEBHOOK_CREATED' }),
    );

    prisma.projectWebhook.findUnique.mockResolvedValue({
      id: 'wh1',
      projectId: 'proj',
      url: 'https://hooks.example.com/rateguard',
      status: 'ACTIVE',
      eventCategories: ['RATE_LIMITED'],
      signingSecretEnc: 'v1.hidden',
      signingSecretHint: 'wxyz',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const listed = await service.get('org', 'proj');
    expect(listed).not.toHaveProperty('signingSecret');
    expect(listed).not.toHaveProperty('signingSecretEnc');
    expect(listed?.signingSecretHint).toBe('wxyz');
  });

  it('lists delivery history only for the project webhook in the authorized org', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 'att1',
        webhookId: 'wh1',
        projectId: 'proj',
        eventId: 'evt1',
        category: 'GATEWAY_ERROR',
        attemptNumber: 1,
        status: 'FAILED',
        httpStatus: 500,
        failureReason: 'receiver_error',
        durationMs: 12,
        retryOutcome: 'EXHAUSTED',
        createdAt: new Date('2026-12-11T00:00:00.000Z'),
      },
    ]);
    const { service, prisma } = buildService({
      prisma: {
        projectWebhook: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'wh1',
            projectId: 'proj',
          }),
        },
        webhookDeliveryAttempt: { findMany },
      },
    });
    const rows = await service.listDeliveries('org', 'proj');
    expect(prisma.project.findFirst).toHaveBeenCalled();
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { projectId: 'proj', webhookId: 'wh1' },
        take: 50,
      }),
    );
    expect(JSON.stringify(rows)).not.toMatch(/signingSecret|whsec_|Bearer /);
    expect(rows[0]?.failureReason).toBe('receiver_error');
  });
});
