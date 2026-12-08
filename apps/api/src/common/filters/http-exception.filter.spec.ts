import { ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';
import { AllExceptionsFilter } from './http-exception.filter';

function capture(exception: unknown): Record<string, unknown> {
  const filter = new AllExceptionsFilter();
  let body: Record<string, unknown> = {};
  const response = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn((payload: Record<string, unknown>) => {
      body = payload;
    }),
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ url: '/v1/gateway/flashshop/posts' }),
    }),
  } as unknown as ArgumentsHost;

  filter.catch(exception, host);
  return body;
}

describe('AllExceptionsFilter', () => {
  it('keeps the rate-limit denial reason on 429', () => {
    const body = capture(
      new HttpException(
        {
          statusCode: 429,
          error: 'Too Many Requests',
          message: 'Rate limit exceeded',
          deniedBy: 'burst',
          deniedWindowId: 'burst',
          policyId: 'pol-1',
          source: 'api_key_policy',
          redisKey: 'rl:w:burst:secret',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      ),
    );

    expect(body).toMatchObject({
      statusCode: 429,
      error: 'Too Many Requests',
      message: 'Rate limit exceeded',
      deniedBy: 'burst',
      deniedWindowId: 'burst',
      policyId: 'pol-1',
      source: 'api_key_policy',
      path: '/v1/gateway/flashshop/posts',
    });
    expect(body.redisKey).toBeUndefined();
    expect(typeof body.timestamp).toBe('string');
  });

  it('does not copy extra fields from other errors', () => {
    const body = capture(
      new HttpException(
        { message: 'Active upstream not found', policyId: 'pol-1' },
        HttpStatus.NOT_FOUND,
      ),
    );

    expect(body.message).toBe('Active upstream not found');
    expect(body.policyId).toBeUndefined();
    expect(body.deniedBy).toBeUndefined();
  });
});
