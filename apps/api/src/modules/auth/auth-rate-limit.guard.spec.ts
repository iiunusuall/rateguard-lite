import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthRateLimitGuard } from './auth-rate-limit.guard';
import { RedisService } from '../../redis/redis.service';

function mockContext(ip = '203.0.113.10'): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        ip,
        socket: { remoteAddress: ip },
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('AuthRateLimitGuard', () => {
  let redis: { incrWithTtl: jest.Mock };
  let configGet: jest.Mock;

  function build(opts: {
    nodeEnv?: string;
    limit?: number;
    rateLimitFailOpen?: boolean;
  } = {}) {
    const { nodeEnv = 'test', limit = 20, rateLimitFailOpen = false } = opts;
    redis = { incrWithTtl: jest.fn() };
    configGet = jest.fn((key: string) => {
      if (key === 'authRateLimitPerMinute') return limit;
      if (key === 'nodeEnv') return nodeEnv;
      if (key === 'rateLimitFailOpen') return rateLimitFailOpen;
      return undefined;
    });
    return new AuthRateLimitGuard(
      redis as unknown as RedisService,
      { get: configGet } as unknown as ConfigService,
    );
  }

  it('allows requests when Redis is healthy and under the limit', async () => {
    const guard = build({ nodeEnv: 'production' });
    redis.incrWithTtl.mockResolvedValue(1);
    await expect(guard.canActivate(mockContext())).resolves.toBe(true);
  });

  it('rejects when the rate limit is exceeded', async () => {
    const guard = build({ nodeEnv: 'production', limit: 2 });
    redis.incrWithTtl.mockResolvedValue(3);
    await expect(guard.canActivate(mockContext())).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });
  });

  it('fails closed with 503 by default when Redis is unavailable', async () => {
    const guard = build({ nodeEnv: 'development' });
    redis.incrWithTtl.mockRejectedValue(new Error('ECONNREFUSED'));
    try {
      await guard.canActivate(mockContext());
      fail('expected HttpException');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      const httpError = error as HttpException;
      expect(httpError.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
      const body = httpError.getResponse() as { message?: string };
      expect(String(body.message ?? '')).not.toMatch(/ECONNREFUSED|redis/i);
    }
  });

  it('fails open only when RATE_LIMIT_FAIL_OPEN is explicitly enabled', async () => {
    const guard = build({ nodeEnv: 'development', rateLimitFailOpen: true });
    redis.incrWithTtl.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(guard.canActivate(mockContext())).resolves.toBe(true);
  });

  it('recovers to normal limiting after Redis returns', async () => {
    const guard = build({ nodeEnv: 'production', limit: 5 });
    redis.incrWithTtl
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce(1);
    await expect(guard.canActivate(mockContext())).rejects.toBeInstanceOf(
      HttpException,
    );
    await expect(guard.canActivate(mockContext())).resolves.toBe(true);
  });
});
