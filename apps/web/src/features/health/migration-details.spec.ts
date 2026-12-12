import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { OpsStatusResponse } from '@rateguard/shared';
import { MigrationDetails } from '@/features/health/migration-details';
import { en, type Messages } from '@/i18n/messages/en';
import { fa } from '@/i18n/messages/fa';
import { getMessage, interpolate, type MessageKey } from '@/i18n/utils';

const both: OpsStatusResponse['migrations'] = {
  state: 'pending',
  pendingCount: 2,
  failedCount: 0,
  rolledBackCount: 1,
  checksumMismatchCount: 0,
  missingLocalCount: 0,
};

function render(dictionary: Messages, migrations: OpsStatusResponse['migrations']) {
  const t = (key: MessageKey, vars?: Record<string, string | number>) =>
    interpolate(getMessage(dictionary, key), vars);
  return renderToStaticMarkup(
    createElement(MigrationDetails, { migrations, t }),
  );
}

describe('Health Center migration details', () => {
  it('shows pending and rolled-back counts together', () => {
    for (const dictionary of [en, fa] as const) {
      const html = render(dictionary, both);
      expect(html).toContain(
        interpolate(dictionary.healthCenter.migrationPendingCount, { count: 2 }),
      );
      expect(html).toContain(
        interpolate(dictionary.healthCenter.migrationRolledBackCount, { count: 1 }),
      );
    }
  });

  it('describes inspection failures without claiming a history mismatch', () => {
    const unavailable = render(en, {
      ...both,
      state: 'unavailable',
      pendingCount: 0,
      rolledBackCount: 0,
    });
    expect(unavailable).toContain(en.healthCenter.migrationUnavailable);
    expect(unavailable).not.toContain(en.healthCenter.migrationInconsistent);

    const databaseDown = render(en, {
      ...both,
      state: 'databaseUnavailable',
      pendingCount: 0,
      rolledBackCount: 0,
    });
    expect(databaseDown).toContain(en.healthCenter.migrationDatabaseUnavailable);
    expect(databaseDown).not.toContain(en.healthCenter.migrationInconsistent);
  });
});
