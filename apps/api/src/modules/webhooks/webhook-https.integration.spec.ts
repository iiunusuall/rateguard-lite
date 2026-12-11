import { ConfigService } from '@nestjs/config';
import { WebhookDeliveryService } from './webhook-delivery.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  materializeTrustedLocalHttpsMaterials,
  startTrustedHttpsReceiver,
} from '../../test-utils/trusted-https-receiver';
import { isRetryableDeliveryFailure } from './webhook-delivery.service';

/**
 * Real TLS handshake tests. Uses a private test CA and never sets
 * rejectUnauthorized=false. Loopback is allowed only via gateway.allowLoopback.
 */
describe('Webhook HTTPS delivery (trusted local CA)', () => {
  const materials = materializeTrustedLocalHttpsMaterials();

  function config(overrides: Record<string, unknown> = {}) {
    return {
      get: jest.fn((path: string) => {
        if (path === 'gateway.allowLoopback') return true;
        if (path === 'gateway.testExtraCaPem') return materials.caPem;
        if (path === 'encryption.key') {
          return 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
        }
        if (path in overrides) return overrides[path];
        return undefined;
      }),
    } as unknown as ConfigService;
  }

  const prisma = {
    webhookDeliveryAttempt: {
      upsert: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  } as unknown as PrismaService;

  it('delivers successfully to a trusted HTTPS receiver', async () => {
    const receiver = await startTrustedHttpsReceiver({
      key: materials.serverKeyPem,
      cert: materials.serverCertPem,
    });
    try {
      const service = new WebhookDeliveryService(prisma, config());
      const result = await service.deliverOnceForTest({
        url: receiver.url,
        signingSecret: 'whsec_test_secret_value_32chars_min',
        projectId: 'proj-https',
        webhookId: 'wh-https',
        eventId: 'evt-https-ok',
      });
      expect(result.ok).toBe(true);
      expect(result.statusCode).toBe(204);
      expect(receiver.hits.length).toBe(1);
      expect(JSON.stringify(prisma)).not.toMatch(/whsec_test_secret/);
    } finally {
      await receiver.close();
    }
  });

  it('rejects an untrusted certificate as network_error without bypass', async () => {
    const rogue = await startTrustedHttpsReceiver({
      key: materials.untrustedKeyPem,
      cert: materials.untrustedCertPem,
    });
    try {
      const service = new WebhookDeliveryService(prisma, config());
      const result = await service.deliverOnceForTest({
        url: rogue.url,
        signingSecret: 'whsec_test_secret_value_32chars_min',
        projectId: 'proj-https',
      });
      expect(result.ok).toBe(false);
      expect(result.errorCode).toBe('network_error');
      expect(isRetryableDeliveryFailure(result)).toBe(true);
    } finally {
      await rogue.close();
    }
  });

  it('classifies connect failures as network_error', async () => {
    const service = new WebhookDeliveryService(prisma, config());
    const result = await service.deliverOnceForTest({
      url: 'https://127.0.0.1:1/hook',
      signingSecret: 'whsec_test_secret_value_32chars_min',
      projectId: 'proj-https',
    });
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('network_error');
  });

  it('classifies hung trusted receivers as timeout', async () => {
    const receiver = await startTrustedHttpsReceiver({
      key: materials.serverKeyPem,
      cert: materials.serverCertPem,
      handler: () => {
        // Intentionally never respond — client AbortController should fire.
      },
    });
    try {
      const service = new WebhookDeliveryService(prisma, config());
      const result = await service.deliverOnceForTest({
        url: receiver.url,
        signingSecret: 'whsec_test_secret_value_32chars_min',
        projectId: 'proj-https',
      });
      expect(result.ok).toBe(false);
      expect(result.errorCode).toBe('timeout');
      expect(isRetryableDeliveryFailure(result)).toBe(true);
    } finally {
      await receiver.close();
    }
  }, 20_000);
});
