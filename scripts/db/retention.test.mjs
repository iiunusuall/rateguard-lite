import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { applyRetention, createBackup } from './lib.mjs';

test('invalid retention is rejected before creating a backup directory or running a dump', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'rateguard-retention-'));
  try {
    for (const retain of [0, -1, 1.5, NaN, Infinity, 'invalid']) {
      let dumpStarted = false;
      await assert.rejects(createBackup({
        container: 'postgres',
        user: 'postgres',
        database: 'rateguard',
        backupDir: path.join(root, 'backups'),
        retain,
        beforeDump: () => { dumpStarted = true; },
      }), /Backup retention must be an integer greater than or equal to 1/);
      assert.equal(dumpStarted, false);
      assert.deepEqual(await readdir(root), []);
      await assert.rejects(applyRetention(root, retain), /Backup retention must be an integer/);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
