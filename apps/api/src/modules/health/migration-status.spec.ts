import {
  assessMigrations,
  selectMigrationAssessment,
  unreadMigrationInspection,
  type MigrationRecord,
} from './migration-status';

const applied = (
  name: string,
  checksum: string,
): MigrationRecord => ({
  migration_name: name,
  checksum,
  finished_at: new Date('2026-01-01T00:00:00.000Z'),
  rolled_back_at: null,
});

describe('assessMigrations', () => {
  const expected = [
    { name: '20260322000000_init', checksum: 'aaa' },
    { name: '20261211100000_pending_invitation_normalized_email', checksum: 'bbb' },
  ];

  it('is up to date when every expected migration is applied with the same checksum', () => {
    expect(
      assessMigrations(expected, [
        applied(expected[0].name, expected[0].checksum),
        applied(expected[1].name, expected[1].checksum),
      ]),
    ).toEqual({
      state: 'upToDate',
      pendingCount: 0,
      failedCount: 0,
      rolledBackCount: 0,
      checksumMismatchCount: 0,
      missingLocalCount: 0,
    });
  });

  it('treats a rolled-back row followed by a successful apply as applied', () => {
    const result = assessMigrations(expected, [
      {
        migration_name: expected[0].name,
        checksum: expected[0].checksum,
        finished_at: new Date('2026-01-01T00:00:00.000Z'),
        rolled_back_at: new Date('2026-01-02T00:00:00.000Z'),
      },
      applied(expected[0].name, expected[0].checksum),
      applied(expected[1].name, expected[1].checksum),
    ]);
    expect(result.state).toBe('upToDate');
    expect(result.rolledBackCount).toBe(0);
  });

  it('counts an expected migration with no successful row as pending', () => {
    const result = assessMigrations(expected, [
      applied(expected[0].name, expected[0].checksum),
    ]);
    expect(result.state).toBe('pending');
    expect(result.pendingCount).toBe(1);
    expect(result.failedCount).toBe(0);
    expect(result.rolledBackCount).toBe(0);
  });

  it('counts a rolled-back migration separately from a pending one', () => {
    const result = assessMigrations(expected, [
      applied(expected[0].name, expected[0].checksum),
      {
        migration_name: expected[1].name,
        checksum: expected[1].checksum,
        finished_at: new Date('2026-01-01T00:00:00.000Z'),
        rolled_back_at: new Date('2026-01-02T00:00:00.000Z'),
      },
    ]);
    expect(result.state).toBe('rolledBack');
    expect(result.rolledBackCount).toBe(1);
    expect(result.pendingCount).toBe(0);
    expect(result.failedCount).toBe(0);
  });

  it('reports a started migration that never finished as failed', () => {
    const result = assessMigrations(expected, [
      applied(expected[0].name, expected[0].checksum),
      applied(expected[1].name, expected[1].checksum),
      {
        migration_name: expected[1].name,
        checksum: expected[1].checksum,
        finished_at: null,
        rolled_back_at: null,
      },
    ]);
    expect(result.state).toBe('failed');
    expect(result.failedCount).toBe(1);
    expect(result.checksumMismatchCount).toBe(0);
  });

  it('separates checksum mismatches from database migrations with no local file', () => {
    const drifted = assessMigrations(expected, [
      applied(expected[0].name, 'different'),
      applied(expected[1].name, expected[1].checksum),
    ]);
    expect(drifted.state).toBe('inconsistent');
    expect(drifted.checksumMismatchCount).toBe(1);
    expect(drifted.missingLocalCount).toBe(0);

    const unknown = assessMigrations(expected, [
      applied(expected[0].name, expected[0].checksum),
      applied(expected[1].name, expected[1].checksum),
      applied('20260101000000_not_in_this_build', 'ccc'),
    ]);
    expect(unknown.state).toBe('inconsistent');
    expect(unknown.missingLocalCount).toBe(1);
    expect(unknown.checksumMismatchCount).toBe(0);
  });

  it('does not call an empty expected set up to date', () => {
    const result = assessMigrations([], []);
    expect(result.state).toBe('inconsistent');
    expect(result.pendingCount).toBe(0);
  });

  it('keeps pending and rolled-back counts when both are present', () => {
    const result = assessMigrations(expected, [
      {
        migration_name: expected[1].name,
        checksum: expected[1].checksum,
        finished_at: new Date('2026-01-01T00:00:00.000Z'),
        rolled_back_at: new Date('2026-01-02T00:00:00.000Z'),
      },
    ]);
    expect(result.state).toBe('pending');
    expect(result.pendingCount).toBe(1);
    expect(result.rolledBackCount).toBe(1);
  });

  it('uses a distinct state when inspection did not finish', () => {
    expect(unreadMigrationInspection('database')).toEqual({
      state: 'databaseUnavailable',
      pendingCount: 0,
      failedCount: 0,
      rolledBackCount: 0,
      checksumMismatchCount: 0,
      missingLocalCount: 0,
    });
    expect(unreadMigrationInspection('files').state).toBe('unavailable');
  });
});

describe('selectMigrationAssessment', () => {
  const load = jest.fn(async () => assessMigrations([], []));

  beforeEach(() => {
    load.mockClear();
  });

  it('does not inspect migrations when PostgreSQL is unavailable', async () => {
    const result = await selectMigrationAssessment({
      postgresUp: false,
      directory: null,
      load,
    });
    expect(load).not.toHaveBeenCalled();
    expect(result.state).toBe('databaseUnavailable');
  });

  it('reports a missing migration directory without reading files', async () => {
    const result = await selectMigrationAssessment({
      postgresUp: true,
      directory: null,
      load,
    });
    expect(load).not.toHaveBeenCalled();
    expect(result.state).toBe('unavailable');
    expect(JSON.stringify(result)).not.toMatch(/[/\\]/);
  });

  it('discards the error when migration files cannot be read', async () => {
    const result = await selectMigrationAssessment({
      postgresUp: true,
      directory: 'present',
      load: async () => {
        throw new Error('EACCES /var/secret/migration.sql');
      },
    });
    const encoded = JSON.stringify(result);
    expect(result.state).toBe('unavailable');
    expect(encoded).not.toContain('EACCES');
    expect(encoded).not.toContain('/var/secret');
    expect(encoded).not.toContain('migration.sql');
  });

  it('keeps an empty migration directory as inspected inconsistent history', async () => {
    const result = await selectMigrationAssessment({
      postgresUp: true,
      directory: 'present',
      load: async () => assessMigrations([], []),
    });
    expect(result.state).toBe('inconsistent');
  });
});
