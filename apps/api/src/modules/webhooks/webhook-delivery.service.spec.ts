import {
  GatewayEventCategory,
  WebhookDeliveryStatus,
  WebhookRetryOutcome,
} from '@prisma/client';
import { WebhookDeliveryService } from './webhook-delivery.service';
import { resetWebhookSchemaCacheForTests } from './webhook-schema';
import {
  encryptSecret,
  generateWebhookSigningSecret,
} from '../../common/crypto/secret-box.util';
import { pinnedHttpRequest } from '../gateway/pinned-http.util';

jest.mock('../gateway/pinned-http.util', () => {
  const actual = jest.requireActual('../gateway/pinned-http.util');
  return {
    ...actual,
    pinnedHttpRequest: jest.fn(),
  };
});

const pinnedHttpRequestMock = pinnedHttpRequest as jest.MockedFunction<
  typeof pinnedHttpRequest
>;

describe('WebhookDeliveryService', () => {
  const key = Buffer.alloc(32, 9);
  const secret = generateWebhookSigningSecret();

  beforeEach(() => {
    resetWebhookSchemaCacheForTests();
    pinnedHttpRequestMock.mockReset();
  });

  it('skips categories outside the MVP notify set', async () => {
    const prisma = {
      $queryRawUnsafe: jest.fn(),
      projectWebhook: { findFirst: jest.fn() },
    };
    const service = new WebhookDeliveryService(
      prisma as never,
      { get: jest.fn() } as never,
    );
    service.notify({
      eventId: 'e1',
      projectId: 'p1',
      category: GatewayEventCategory.SUCCESS,
      statusCode: 200,
      method: 'GET',
      path: '/ok',
      latencyMs: 1,
      upstreamSlug: null,
      createdAt: new Date(),
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(prisma.projectWebhook.findFirst).not.toHaveBeenCalled();
  });

  it('rejects SSRF destinations without claiming success', async () => {
    const service = new WebhookDeliveryService(
      {} as never,
      {
        get: (path: string) =>
          path === 'gateway.allowLoopback' ? false : undefined,
      } as never,
    );
    const result = await service.deliverOnceForTest({
      url: 'https://127.0.0.1/hook',
      signingSecret: secret,
      projectId: 'p1',
    });
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('ssrf_rejected');
    expect(pinnedHttpRequestMock).not.toHaveBeenCalled();
  });

  it('reports successful delivery only for 2xx responses', async () => {
    pinnedHttpRequestMock.mockResolvedValue({
      statusCode: 204,
      headers: {},
      body: Buffer.alloc(0),
      truncated: false,
    });

    const service = new WebhookDeliveryService(
      {} as never,
      {
        get: (path: string) =>
          path === 'gateway.allowLoopback' ? true : undefined,
      } as never,
    );
    const result = await service.deliverOnceForTest({
      url: 'https://127.0.0.1/hook',
      signingSecret: secret,
      projectId: 'p1',
    });
    expect(result.ok).toBe(true);
    expect(result.statusCode).toBe(204);
    expect(pinnedHttpRequestMock).toHaveBeenCalledWith(
      expect.any(URL),
      expect.objectContaining({
        method: 'POST',
        throwOnOversized: false,
        addresses: [{ address: '127.0.0.1', family: 4 }],
      }),
    );
    const init = pinnedHttpRequestMock.mock.calls[0][1];
    expect(init.headers?.['X-RateGuard-Signature']).toMatch(
      /^sha256=[0-9a-f]{64}$/,
    );
    expect(String(init.body)).not.toMatch(/whsec_|password|rawKey/i);
    expect(JSON.parse(String(init.body)).type).toBe('WEBHOOK_TEST');
  });

  it('treats truncated oversized receiver bodies as delivered when status is 2xx', async () => {
    pinnedHttpRequestMock.mockResolvedValue({
      statusCode: 200,
      headers: {},
      body: Buffer.alloc(64 * 1024, 0x61),
      truncated: true,
    });
    const service = new WebhookDeliveryService(
      {} as never,
      {
        get: (path: string) =>
          path === 'gateway.allowLoopback' ? true : undefined,
      } as never,
    );
    const result = await service.deliverOnceForTest({
      url: 'https://127.0.0.1/hook',
      signingSecret: secret,
      projectId: 'p1',
    });
    expect(result.ok).toBe(true);
    expect(result.statusCode).toBe(200);
  });

  it('retries at most twice on failure', async () => {
    resetWebhookSchemaCacheForTests();
    pinnedHttpRequestMock
      .mockResolvedValueOnce({
        statusCode: 500,
        headers: {},
        body: Buffer.alloc(0),
        truncated: false,
      })
      .mockResolvedValueOnce({
        statusCode: 500,
        headers: {},
        body: Buffer.alloc(0),
        truncated: false,
      });

    const prisma = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
      projectWebhook: {
        findFirst: jest.fn().mockResolvedValue({
          url: 'https://127.0.0.1/hook',
          status: 'ACTIVE',
          eventCategories: [GatewayEventCategory.RATE_LIMITED],
          signingSecretEnc: encryptSecret(secret, key),
        }),
      },
    };
    const service = new WebhookDeliveryService(prisma as never, {
      get: (path: string) => {
        if (path === 'gateway.allowLoopback') return true;
        if (path === 'encryption.key') return key.toString('base64');
        return undefined;
      },
    } as never);

    await (
      service as unknown as { deliver: (i: unknown) => Promise<void> }
    ).deliver({
      eventId: 'e1',
      projectId: 'p1',
      category: GatewayEventCategory.RATE_LIMITED,
      statusCode: 429,
      method: 'GET',
      path: '/x',
      latencyMs: 2,
      upstreamSlug: null,
      createdAt: new Date(),
    });

    expect(pinnedHttpRequestMock).toHaveBeenCalledTimes(2);
  });

  function historyPrisma(options?: { failWrite?: boolean }) {
    const rows: Array<Record<string, unknown>> = [];
    const attempts = {
      upsert: jest.fn(
        (args: {
          where: {
            webhookId_eventId_attemptNumber: {
              webhookId: string;
              eventId: string;
              attemptNumber: number;
            };
          };
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        }) => {
          if (options?.failWrite) {
            throw new Error('db down');
          }
          const key = args.where.webhookId_eventId_attemptNumber;
          const index = rows.findIndex(
            (row) =>
              row.webhookId === key.webhookId &&
              row.eventId === key.eventId &&
              row.attemptNumber === key.attemptNumber,
          );
          if (index < 0) {
            rows.push({ ...args.create, createdAt: new Date() });
          } else {
            rows[index] = { ...rows[index], ...args.update };
          }
          return rows[index < 0 ? rows.length - 1 : index];
        },
      ),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    };
    return {
      rows,
      prisma: {
        $queryRawUnsafe: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
        projectWebhook: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'wh1',
            url: 'https://127.0.0.1/hook',
            status: 'ACTIVE',
            eventCategories: [GatewayEventCategory.GATEWAY_ERROR],
            signingSecretEnc: encryptSecret(secret, key),
          }),
        },
        webhookDeliveryAttempt: attempts,
      },
    };
  }

  function config() {
    return {
      get: (path: string) => {
        if (path === 'gateway.allowLoopback') return true;
        if (path === 'encryption.key') return key.toString('base64');
        if (path === 'webhooks.deliveryRetentionDays') return 30;
        return undefined;
      },
    } as never;
  }

  async function deliver(
    service: WebhookDeliveryService,
    eventId: string,
    category = GatewayEventCategory.GATEWAY_ERROR,
  ) {
    await (
      service as unknown as { deliver: (i: unknown) => Promise<void> }
    ).deliver({
      eventId,
      projectId: 'p1',
      category,
      statusCode: 503,
      method: 'GET',
      path: '/users/1',
      latencyMs: 4,
      upstreamSlug: 'acme',
      createdAt: new Date(),
    });
  }

  it('records a successful delivery without secrets', async () => {
    pinnedHttpRequestMock.mockResolvedValue({
      statusCode: 200,
      headers: {},
      body: Buffer.alloc(0),
      truncated: false,
    });
    const { prisma, rows } = historyPrisma();
    const service = new WebhookDeliveryService(prisma as never, config());
    await deliver(service, 'evt-ok');
    expect(rows).toEqual([
      expect.objectContaining({
        status: WebhookDeliveryStatus.DELIVERED,
        httpStatus: 200,
        attemptNumber: 1,
        retryOutcome: WebhookRetryOutcome.NONE,
        failureReason: null,
      }),
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/whsec_|signingSecret|Bearer /);
    expect(prisma.webhookDeliveryAttempt.deleteMany).toHaveBeenCalled();
  });

  it('does not retry permanent HTTP 404 failures', async () => {
    pinnedHttpRequestMock.mockResolvedValue({
      statusCode: 404,
      headers: {},
      body: Buffer.alloc(0),
      truncated: false,
    });
    const store = historyPrisma();
    const service = new WebhookDeliveryService(store.prisma as never, config());
    await deliver(service, 'evt-404');
    expect(pinnedHttpRequestMock).toHaveBeenCalledTimes(1);
    expect(store.rows.at(-1)).toEqual(
      expect.objectContaining({
        status: WebhookDeliveryStatus.FAILED,
        httpStatus: 404,
        retryOutcome: WebhookRetryOutcome.NOT_RETRYABLE,
        failureReason: 'receiver_error',
      }),
    );
  });

  it('records retry success after a connection failure', async () => {
    pinnedHttpRequestMock
      .mockRejectedValueOnce(new Error('connect ECONNREFUSED'))
      .mockResolvedValueOnce({
        statusCode: 204,
        headers: {},
        body: Buffer.alloc(0),
        truncated: false,
      });
    const store = historyPrisma();
    const service = new WebhookDeliveryService(store.prisma as never, config());
    await deliver(service, 'evt-retry');
    expect(pinnedHttpRequestMock).toHaveBeenCalledTimes(2);
    expect(store.rows.map((row) => row.retryOutcome)).toEqual([
      WebhookRetryOutcome.SCHEDULED,
      WebhookRetryOutcome.NONE,
    ]);
    expect(store.rows[1]).toEqual(
      expect.objectContaining({
        status: WebhookDeliveryStatus.DELIVERED,
        attemptNumber: 2,
      }),
    );
    expect(JSON.stringify(store.rows)).not.toContain('ECONNREFUSED');
  });

  it('marks retry exhaustion after two server errors', async () => {
    pinnedHttpRequestMock.mockResolvedValue({
      statusCode: 503,
      headers: {},
      body: Buffer.alloc(0),
      truncated: false,
    });
    const store = historyPrisma();
    const service = new WebhookDeliveryService(store.prisma as never, config());
    await deliver(service, 'evt-exhaust');
    expect(store.rows).toHaveLength(2);
    expect(store.rows[1]).toEqual(
      expect.objectContaining({
        status: WebhookDeliveryStatus.FAILED,
        retryOutcome: WebhookRetryOutcome.EXHAUSTED,
        attemptNumber: 2,
      }),
    );
  });

  it('still delivers when history persistence fails', async () => {
    pinnedHttpRequestMock.mockResolvedValue({
      statusCode: 200,
      headers: {},
      body: Buffer.alloc(0),
      truncated: false,
    });
    const store = historyPrisma({ failWrite: true });
    const service = new WebhookDeliveryService(store.prisma as never, config());
    await expect(deliver(service, 'evt-db')).resolves.toBeUndefined();
    expect(pinnedHttpRequestMock).toHaveBeenCalledTimes(1);
  });

  it('keeps concurrent deliveries as separate history rows', async () => {
    pinnedHttpRequestMock.mockImplementation(() => ({
      statusCode: 200,
      headers: {},
      body: Buffer.alloc(0),
      truncated: false,
    }));
    const store = historyPrisma();
    const service = new WebhookDeliveryService(store.prisma as never, config());
    await Promise.all([
      deliver(service, 'evt-a'),
      deliver(service, 'evt-b'),
    ]);
    const delivered = store.rows.filter(
      (row) => row.status === WebhookDeliveryStatus.DELIVERED,
    );
    expect(delivered.map((row) => row.eventId).sort()).toEqual([
      'evt-a',
      'evt-b',
    ]);
  });
});
