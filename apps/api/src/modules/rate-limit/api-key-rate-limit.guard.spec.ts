import { ExecutionContext, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { ApiKey, ApiKeyStatus, GatewayEventCategory } from '@prisma/client';
import { ApiKeyRateLimitGuard } from './api-key-rate-limit.guard';

function apiKey(): ApiKey {
  return {
    id: 'key-1',
    projectId: 'proj-1',
    userId: 'user-1',
    name: 'demo',
    keyHash: 'hash',
    keyPrefix: 'rg_live',
    status: ApiKeyStatus.ACTIVE,
    policyId: null,
    requestsPerMinute: 60,
    requestsPerDay: 1000,
    expiresAt: null,
    lastUsedAt: null,
    revokedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function context(): ExecutionContext {
  const request = {
    header: (name: string) => (name === 'x-api-key' ? 'raw-key' : undefined),
    method: 'GET',
    path: '/v1/gateway/acme/users/123',
    params: { upstreamSlug: 'acme', path: ['users', '123'] },
    ip: '203.0.113.10',
    socket: { remoteAddress: '203.0.113.10' },
  };
  return {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => ({ setHeader: jest.fn() }),
    }),
  } as unknown as ExecutionContext;
}

describe('ApiKeyRateLimitGuard infrastructure failures', () => {
  it('records a 503 gateway error and still fail-closes when Redis is down', async () => {
    const record = jest.fn();
    const guard = new ApiKeyRateLimitGuard(
      {
        findActiveByRawKey: jest.fn().mockResolvedValue(apiKey()),
        touchLastUsed: jest.fn(),
      } as never,
      {
        consume: jest
          .fn()
          .mockRejectedValue(
            new ServiceUnavailableException(
              'Rate limiting temporarily unavailable. Try again later.',
            ),
          ),
      } as never,
      { record } as never,
      {
        upstream: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'up-1',
            projectId: 'proj-1',
            slug: 'acme',
            status: 'ACTIVE',
          }),
        },
      } as never,
    );

    await expect(guard.canActivate(context())).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'proj-1',
        apiKeyId: 'key-1',
        method: 'GET',
        path: '/users/123',
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        category: GatewayEventCategory.GATEWAY_ERROR,
        rateLimited: false,
      }),
    );
    const recorded = record.mock.calls[0]?.[0] as { path?: string } | undefined;
    const payload = JSON.stringify(recorded ?? {});
    expect(payload).not.toMatch(/raw-key|authorization/i);
  });

  it('still returns 503 when analytics recording throws', async () => {
    const guard = new ApiKeyRateLimitGuard(
      {
        findActiveByRawKey: jest.fn().mockResolvedValue(apiKey()),
        touchLastUsed: jest.fn(),
      } as never,
      {
        consume: jest
          .fn()
          .mockRejectedValue(new ServiceUnavailableException('unavailable')),
      } as never,
      {
        record: () => {
          throw new Error('analytics down');
        },
      } as never,
      {
        upstream: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'up-1',
            projectId: 'proj-1',
            slug: 'acme',
            status: 'ACTIVE',
          }),
        },
      } as never,
    );

    await expect(guard.canActivate(context())).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('does not consume quota when the gateway upstream is missing or inactive', async () => {
    const consume = jest.fn();
    const touchLastUsed = jest.fn();
    const guard = new ApiKeyRateLimitGuard(
      {
        findActiveByRawKey: jest.fn().mockResolvedValue(apiKey()),
        touchLastUsed,
      } as never,
      { consume } as never,
      { record: jest.fn() } as never,
      {
        upstream: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
      } as never,
    );

    await expect(guard.canActivate(context())).resolves.toBe(true);
    expect(consume).not.toHaveBeenCalled();
    expect(touchLastUsed).toHaveBeenCalled();
  });
});
