import type { OpsMigrationState, OpsStatusResponse } from '@rateguard/shared';
import type { MessageKey } from '@/i18n/utils';

const MIGRATION_MESSAGE: Record<OpsMigrationState, MessageKey> = {
  upToDate: 'healthCenter.migrationUpToDate',
  pending: 'healthCenter.migrationPending',
  rolledBack: 'healthCenter.migrationRolledBack',
  failed: 'healthCenter.migrationFailed',
  inconsistent: 'healthCenter.migrationInconsistent',
  databaseUnavailable: 'healthCenter.migrationDatabaseUnavailable',
  unavailable: 'healthCenter.migrationUnavailable',
};

const COUNT_MESSAGES: Array<{
  count: keyof OpsStatusResponse['migrations'];
  key: MessageKey;
}> = [
  { count: 'pendingCount', key: 'healthCenter.migrationPendingCount' },
  { count: 'failedCount', key: 'healthCenter.migrationFailedCount' },
  { count: 'rolledBackCount', key: 'healthCenter.migrationRolledBackCount' },
  {
    count: 'checksumMismatchCount',
    key: 'healthCenter.migrationChecksumMismatchCount',
  },
  { count: 'missingLocalCount', key: 'healthCenter.migrationMissingLocalCount' },
];

export function MigrationDetails({
  migrations,
  t,
}: {
  migrations: OpsStatusResponse['migrations'];
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
}) {
  const lines = [t(MIGRATION_MESSAGE[migrations.state])];
  for (const item of COUNT_MESSAGES) {
    const count = migrations[item.count];
    if (typeof count === 'number' && count > 0) {
      lines.push(t(item.key, { count }));
    }
  }

  return (
    <>
      {lines.map((line, index) => (
        <p key={`${index}-${line}`}>{line}</p>
      ))}
    </>
  );
}
