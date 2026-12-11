import { Prisma } from '@prisma/client';
import { ensureDefaultPolicyForProject } from './ensure-default-policy';

describe('ensureDefaultPolicyForProject', () => {
  it('returns true when a default already exists', async () => {
    const db = {
      rateLimitPolicy: {
        findFirst: jest.fn().mockResolvedValue({ id: 'existing' }),
        create: jest.fn(),
      },
    };
    await expect(ensureDefaultPolicyForProject(db, 'proj-1')).resolves.toBe(
      true,
    );
    expect(db.rateLimitPolicy.create).not.toHaveBeenCalled();
  });

  it('creates a default when none exists', async () => {
    const db = {
      rateLimitPolicy: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'new' }),
      },
    };
    await expect(ensureDefaultPolicyForProject(db, 'proj-1')).resolves.toBe(
      true,
    );
    expect(db.rateLimitPolicy.create).toHaveBeenCalledTimes(1);
  });

  it('treats concurrent P2002 unique conflicts as success', async () => {
    const db = {
      rateLimitPolicy: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockRejectedValue(
          new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
            code: 'P2002',
            clientVersion: 'test',
            meta: { target: ['projectId'] },
          }),
        ),
      },
    };
    await expect(ensureDefaultPolicyForProject(db, 'proj-1')).resolves.toBe(
      true,
    );
  });

  it('rethrows unexpected database errors', async () => {
    const db = {
      rateLimitPolicy: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockRejectedValue(new Error('connection reset')),
      },
    };
    await expect(ensureDefaultPolicyForProject(db, 'proj-1')).rejects.toThrow(
      /connection reset/,
    );
  });
});
