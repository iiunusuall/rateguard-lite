import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ORG_AUDIT_ACTIONS } from '@rateguard/shared';
import { en } from '@/i18n/messages/en';
import { fa } from '@/i18n/messages/fa';
import { BackupGuidance } from '@/features/health/backup-guidance';

function guidance(copy: {
  backupTitle: string;
  backupBody: string;
  backupRestore: string;
  backupEncryption: string;
  backupRedis: string;
}) {
  return [copy.backupTitle, copy.backupBody, copy.backupRestore, copy.backupEncryption, copy.backupRedis].join(
    '\n',
  );
}

describe('Health Center backup guidance', () => {
  it('describes host backup and restore limits without a restore action', () => {
    for (const copy of [en.healthCenter, fa.healthCenter]) {
      const text = guidance(copy);
      expect(text).toContain('npm run db:backup');
      expect(text).toContain('ENCRYPTION_KEY');
      expect(text.toLowerCase()).toContain('redis');
      const html = renderToStaticMarkup(
        createElement(BackupGuidance, {
          title: copy.backupTitle,
          body: copy.backupBody,
          restore: copy.backupRestore,
          encryption: copy.backupEncryption,
          redis: copy.backupRedis,
        }),
      );
      expect(html).toContain('npm run db:backup');
      expect(html).toContain('ENCRYPTION_KEY');
      expect(html.toLowerCase()).not.toContain('<button');
      expect(html).not.toContain('type="file"');
      expect(html).not.toContain('db:restore');
    }
  });

  it('keeps API key updates in the shared organization audit catalog', () => {
    expect(ORG_AUDIT_ACTIONS).toContain('API_KEY_UPDATED');
    expect(ORG_AUDIT_ACTIONS).not.toContain('USER_LOGIN');
  });
});