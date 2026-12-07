import { GatewayEventCategory } from '@prisma/client';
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
});
