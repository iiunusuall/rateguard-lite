import { Prisma } from '@prisma/client';
import { isMissingPolicySchemaError } from './policy-schema';

describe('isMissingPolicySchemaError', () => {
  it('accepts P2021 mentioning RateLimitPolicy', () => {
    const error = new Prisma.PrismaClientKnownRequestError(
      'Table RateLimitPolicy does not exist',
      { code: 'P2021', clientVersion: 'test', meta: { table: 'RateLimitPolicy' } },
    );
    expect(isMissingPolicySchemaError(error)).toBe(true);
  });

  it('accepts P2022 mentioning policyId', () => {
    const error = new Prisma.PrismaClientKnownRequestError(
      'The column `policyId` does not exist in the current database.',
      { code: 'P2022', clientVersion: 'test', meta: { column: 'ApiKey.policyId' } },
    );
    expect(isMissingPolicySchemaError(error)).toBe(true);
  });

  it('rejects unrelated P2021 errors', () => {
    const error = new Prisma.PrismaClientKnownRequestError(
      'Table User does not exist',
      { code: 'P2021', clientVersion: 'test', meta: { table: 'User' } },
    );
    expect(isMissingPolicySchemaError(error)).toBe(false);
  });

  it('rejects generic does-not-exist errors without policy context', () => {
    expect(
      isMissingPolicySchemaError(new Error('relation "Foo" does not exist')),
    ).toBe(false);
  });

  it('rejects unrelated errors', () => {
    expect(isMissingPolicySchemaError(new Error('connection refused'))).toBe(
      false,
    );
  });
});
