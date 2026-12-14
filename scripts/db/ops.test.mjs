import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyRetention,
  createBackup,
  isInside,
  resolveTargetDatabase,
  restoreBackup,
  verifyBackupFile,
  writeExclusiveFile,
} from './lib.mjs';

const container = `rateguard-backup-it-${process.pid}`;
const user = 'rgtest';
const sourceDb = 'rg_src';
const destDb = 'rg_dst';
const here = path.dirname(fileURLToPath(import.meta.url));

assert.notEqual(container, 'rateguard-postgres');

function exec(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out = [];
    const err = [];
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      const stdout = Buffer.concat(out).toString('utf8');
      const stderr = Buffer.concat(err).toString('utf8');
      if (code !== 0) {
        const failure = new Error(stderr.trim() || stdout.trim() || `${cmd} failed (${code})`);
        failure.stdout = stdout;
        failure.stderr = stderr;
        failure.exitCode = code;
        reject(failure);
        return;
      }
      resolve({ stdout, stderr, exitCode: 0 });
    });
  });
}

async function symlinkInDir(directory, targetName, linkName) {
  const linkPath = path.join(directory, linkName);
  try {
    await symlink(targetName, linkPath, 'file');
  } catch (error) {
    if (!error || error.code !== 'EPERM') throw error;
    await exec('wsl', ['-e', 'ln', '-sfn', targetName, linkName], directory);
  }
  assert.equal((await lstat(linkPath)).isSymbolicLink(), true);
  return linkPath;
}

/** Run retention where symlinks are followed, so a link cannot hide a delete. */
async function applyRetentionFollowable(directory, retain, linkPath) {
  let follows = false;
  try {
    await realpath(linkPath);
    follows = true;
  } catch {
    follows = false;
  }
  if (follows) return applyRetention(directory, retain);
  const script = [
    "import { applyRetention } from '/opt/db/lib.mjs';",
    `const result = await applyRetention('/work', ${retain});`,
    'process.stdout.write(JSON.stringify(result));',
  ].join('\n');
  const { stdout } = await exec('docker', [
    'run',
    '--rm',
    '-v',
    `${here}:/opt/db:ro`,
    '-v',
    `${directory}:/work`,
    'node:22-alpine',
    'node',
    '--input-type=module',
    '-e',
    script,
  ]);
  return JSON.parse(stdout);
}

async function psql(database, sql) {
  return exec('docker', [
    'exec',
    container,
    'psql',
    '-U',
    user,
    '-d',
    database,
    '-v',
    'ON_ERROR_STOP=1',
    '-tA',
    '-c',
    sql,
  ]);
}

before(async () => {
  await exec('docker', ['rm', '-f', container]).catch(() => {});
  await exec('docker', [
    'run',
    '-d',
    '--name',
    container,
    '-e',
    'POSTGRES_HOST_AUTH_METHOD=trust',
    '-e',
    'POSTGRES_USER=rgtest',
    '-e',
    'POSTGRES_DB=rg_src',
    'postgres:16-alpine',
  ]);
  let ready = false;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      // The initialization server listens on Unix sockets only. Wait for
      // the final TCP server and an actual successful query.
      await exec('docker', [
        'exec', container, 'psql', '-h', '127.0.0.1', '-U', user, '-d',
        sourceDb, '-v', 'ON_ERROR_STOP=1', '-c', 'SELECT 1',
      ]);
      ready = true;
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  if (!ready) throw new Error('Throwaway Postgres did not become ready');
  await psql(sourceDb, 'CREATE TABLE kept (id int); INSERT INTO kept VALUES (7);');
  await psql('postgres', 'CREATE DATABASE rg_dst;');
});

after(async () => {
  await exec('docker', ['rm', '-f', container]).catch(() => {});
});

test('refuses an ambiguous or unsafe database target', () => {
  assert.throws(
    () => resolveTargetDatabase({ databaseFlag: 'rg_src', envDatabase: 'rg_other' }),
    /name different databases/,
  );
  assert.throws(
    () => resolveTargetDatabase({ databaseFlag: 'rg_src;drop' }),
    /plain PostgreSQL identifier/,
  );
  assert.throws(() => resolveTargetDatabase({}), /target database is explicit/);
  assert.equal(resolveTargetDatabase({ databaseFlag: 'rg_dst' }), 'rg_dst');
});

test('isInside stays inside the backup directory', () => {
  const root = path.resolve(os.tmpdir(), 'rg-backup-root');
  assert.equal(isInside(root, path.join(root, 'rateguard-20200101T000000Z.dump')), true);
  assert.equal(isInside(root, root), false);
  assert.equal(isInside(root, path.resolve(root, '..', 'outside.dump')), false);
});

test('successful backup, no overwrite, and paths with spaces', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rg backup ops '));
  const created = await createBackup({
    container,
    user,
    database: sourceDb,
    backupDir: dir,
    retain: 14,
    stamp: '20260101T000001Z',
  });
  assert.match(path.basename(created.file), /^rateguard-20260101T000001Z\.dump$/);
  assert.equal(created.sha256.length, 64);
  assert.equal(created.database, sourceDb);
  const info = await stat(created.file);
  assert.ok(info.size > 0);
  const verified = await verifyBackupFile(created.file);
  assert.equal(verified.sha256, created.sha256);
  const checksum = await readFile(`${created.file}.sha256`, 'utf8');
  assert.match(checksum, new RegExp(`^${created.sha256}  rateguard-20260101T000001Z\\.dump`));
  await assert.rejects(
    () =>
      createBackup({
        container,
        user,
        database: sourceDb,
        backupDir: dir,
        retain: 14,
        stamp: '20260101T000001Z',
      }),
    /Refusing to overwrite/,
  );
  const after = await verifyBackupFile(created.file);
  assert.equal(after.sha256, created.sha256);
  await rm(dir, { recursive: true, force: true });
});

test('failed backup exits non-zero and writes no dump', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rg-backup-fail-'));
  const missing = 'rateguard-backup-missing-it';
  assert.notEqual(missing, 'rateguard-postgres');
  const cli = spawn(process.execPath, [
    path.join(here, 'backup.mjs'),
    '--container',
    missing,
    '--user',
    user,
    '--database',
    sourceDb,
    '--dir',
    dir,
    '--retain',
    '3',
  ], { shell: false, windowsHide: true });
  const stderr = [];
  cli.stderr.on('data', (chunk) => stderr.push(chunk));
  const code = await new Promise((resolve) => cli.on('close', resolve));
  const text = Buffer.concat(stderr).toString('utf8');
  assert.notEqual(code, 0);
  assert.doesNotMatch(text, /postgres(?:ql)?:\/\//i);
  assert.doesNotMatch(text, /PGPASSWORD=/i);
  const names = await (await import('node:fs/promises')).readdir(dir);
  assert.equal(names.some((name) => name.endsWith('.dump')), false);
  await rm(dir, { recursive: true, force: true });
});

test('operator commands back up, dry-run, and restore into a fresh database', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rg operator drill '));
  const drillDb = 'rg_cli_drill';
  try {
    await psql('postgres', 'CREATE DATABASE rg_cli_drill;');
    await exec(process.execPath, [
      path.join(here, 'backup.mjs'), '--container', container, '--user', user,
      '--database', sourceDb, '--dir', dir, '--retain', '1',
    ]);
    const dumps = (await readdir(dir)).filter((name) => name.endsWith('.dump'));
    assert.equal(dumps.length, 1);
    const restoreArgs = [
      path.join(here, 'restore.mjs'), '--container', container, '--user', user,
      '--database', drillDb, '--file', path.join(dir, dumps[0]),
    ];
    const dryRun = await exec(process.execPath, [...restoreArgs, '--dry-run']);
    assert.match(dryRun.stdout, /No data was written/);
    const empty = await psql(drillDb, "SELECT to_regclass('public.kept');");
    assert.equal(empty.stdout.trim(), '');

    await exec(process.execPath, [...restoreArgs, '--confirm', drillDb]);
    const rows = await psql(drillDb, 'SELECT id FROM kept;');
    assert.equal(rows.stdout.trim(), '7');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('invalid backup and checksum mismatch are rejected', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rg-backup-bad-'));
  const dump = path.join(dir, 'rateguard-20990101T000000Z.dump');
  await writeFile(dump, Buffer.from('hello'));
  await writeFile(`${dump}.sha256`, `${'a'.repeat(64)}  rateguard-20990101T000000Z.dump\n`);
  await assert.rejects(() => verifyBackupFile(dump), /not a PostgreSQL custom-format dump/);

  const goodDir = await mkdtemp(path.join(os.tmpdir(), 'rg-backup-good-'));
  const good = await createBackup({
    container,
    user,
    database: sourceDb,
    backupDir: goodDir,
    retain: 2,
    stamp: '20260101T000002Z',
  });
  const original = await readFile(`${good.file}.sha256`, 'utf8');
  await writeFile(`${good.file}.sha256`, `${'b'.repeat(64)}  rateguard-20260101T000002Z.dump\n`);
  await assert.rejects(
    () =>
      restoreBackup({
        container: 'rateguard-backup-missing-it',
        user,
        database: destDb,
        backupFile: good.file,
        confirm: destDb,
      }),
    /checksum does not match/,
  );
  await writeFile(`${good.file}.sha256`, original);
  await rm(dir, { recursive: true, force: true });
  await rm(goodDir, { recursive: true, force: true });
});

test('restore requires confirmation and refuses before writing', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rg backup restore '));
  const created = await createBackup({
    container,
    user,
    database: sourceDb,
    backupDir: dir,
    retain: 2,
    stamp: '20260101T000003Z',
  });
  await assert.rejects(
    () =>
      restoreBackup({
        container,
        user,
        database: destDb,
        backupFile: created.file,
      }),
    /Refusing to restore into database "rg_dst"/,
  );
  const beforeRows = await psql(destDb, "SELECT to_regclass('public.kept');");
  assert.equal(beforeRows.stdout.trim(), '');

  const dry = await restoreBackup({
    container,
    user,
    database: destDb,
    backupFile: created.file,
    dryRun: true,
  });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.database, destDb);
  assert.ok(dry.entries > 0);
  const afterDry = await psql(destDb, "SELECT to_regclass('public.kept');");
  assert.equal(afterDry.stdout.trim(), '');

  await restoreBackup({
    container,
    user,
    database: destDb,
    backupFile: created.file,
    confirm: destDb,
  });
  const rows = await psql(destDb, 'SELECT id FROM kept;');
  assert.equal(rows.stdout.trim(), '7');

  await assert.rejects(
    () =>
      restoreBackup({
        container,
        user,
        database: destDb,
        backupFile: created.file,
        confirm: destDb,
      }),
    /already exists/,
  );
  const still = await psql(destDb, 'SELECT id FROM kept;');
  assert.equal(still.stdout.trim(), '7');

  await restoreBackup({
    container,
    user,
    database: destDb,
    backupFile: created.file,
    confirm: destDb,
    replaceObjects: true,
  });
  const replaced = await psql(destDb, 'SELECT id FROM kept;');
  assert.equal(replaced.stdout.trim(), '7');
  await rm(dir, { recursive: true, force: true });
});

test('retention keeps the newest backups and ignores unrelated paths', async () => {
  const parent = await mkdtemp(path.join(os.tmpdir(), 'rg-backup-retain-'));
  const dir = path.join(parent, 'keep me');
  const outside = path.join(parent, 'outside.txt');
  await mkdir(dir);
  await writeFile(outside, 'do-not-delete');
  const seed = await createBackup({
    container,
    user,
    database: sourceDb,
    backupDir: dir,
    retain: 5,
    stamp: '20260101T000010Z',
  });
  const bytes = await readFile(seed.file);
  for (const stamp of ['20200101T000000Z', '20210101T000000Z', '20220101T000000Z']) {
    const name = `rateguard-${stamp}.dump`;
    const file = path.join(dir, name);
    await writeFile(file, bytes);
    const { createHash } = await import('node:crypto');
    const digest = createHash('sha256').update(bytes).digest('hex');
    await writeFile(`${file}.sha256`, `${digest}  ${name}\n`);
  }
  await writeFile(path.join(dir, 'notes.txt'), 'keep');
  const first = await applyRetention(dir, 2);
  assert.equal(first.deleted.length, 2);
  assert.ok(first.deleted.includes('rateguard-20200101T000000Z.dump'));
  assert.ok(first.deleted.includes('rateguard-20210101T000000Z.dump'));
  await stat(path.join(dir, 'rateguard-20220101T000000Z.dump'));
  await stat(seed.file);
  assert.equal(await readFile(path.join(dir, 'notes.txt'), 'utf8'), 'keep');
  assert.equal(await readFile(outside, 'utf8'), 'do-not-delete');

  const only = await mkdtemp(path.join(os.tmpdir(), 'rg-backup-only-'));
  const lone = path.join(only, 'rateguard-20230101T000000Z.dump');
  await writeFile(lone, bytes);
  const { createHash } = await import('node:crypto');
  const digest = createHash('sha256').update(bytes).digest('hex');
  await writeFile(`${lone}.sha256`, `${digest}  rateguard-20230101T000000Z.dump\n`);
  const kept = await applyRetention(only, 1);
  assert.deepEqual(kept.deleted, []);
  await stat(lone);

  const linkName = path.join(dir, 'rateguard-19990101T000000Z.dump');
  let linked = false;
  try {
    await symlink(outside, linkName);
    linked = true;
  } catch {
    linked = false;
  }
  if (linked) {
    await writeFile(`${linkName}.sha256`, `${digest}  rateguard-19990101T000000Z.dump\n`);
    await applyRetention(dir, 1);
    assert.equal(await readFile(outside, 'utf8'), 'do-not-delete');
  }

  await rm(parent, { recursive: true, force: true });
  await rm(only, { recursive: true, force: true });
});

test('same-timestamp failure cleanup does not delete a published backup', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rg-backup-race-'));
  const stamp = '20260101T000050Z';
  let releaseLoser = () => {};
  const hold = new Promise((resolve) => {
    releaseLoser = resolve;
  });
  let loserReady = () => {};
  const loserEntered = new Promise((resolve) => {
    loserReady = resolve;
  });
  const loser = createBackup({
    container: 'rateguard-backup-missing-it',
    user,
    database: sourceDb,
    backupDir: dir,
    retain: 5,
    stamp,
    beforeDump: async () => {
      loserReady();
      await hold;
    },
  });
  try {
    await Promise.race([
      loserEntered,
      new Promise((_, reject) => {
        setTimeout(() => reject(new Error('loser did not enter the backup attempt')), 15000);
      }),
    ]);
    const winner = await createBackup({
      container,
      user,
      database: sourceDb,
      backupDir: dir,
      retain: 5,
      stamp,
    });
    releaseLoser();
    await assert.rejects(loser);
    const verified = await verifyBackupFile(winner.file);
    assert.equal(verified.sha256, winner.sha256);
    const names = await readdir(dir);
    assert.deepEqual(
      names.filter((name) => name.endsWith('.dump')).sort(),
      ['rateguard-20260101T000050Z.dump'],
    );
  } finally {
    releaseLoser();
    await rm(dir, { recursive: true, force: true });
  }
});

test('overlapping restores do not share list files', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rg-restore-lists-'));
  const created = await createBackup({
    container,
    user,
    database: sourceDb,
    backupDir: dir,
    retain: 2,
    stamp: '20260101T000051Z',
  });
  const seen = [];
  await Promise.all([
    restoreBackup({
      container,
      user,
      database: destDb,
      backupFile: created.file,
      dryRun: true,
      observe: (paths) => seen.push(paths),
    }),
    restoreBackup({
      container,
      user,
      database: destDb,
      backupFile: created.file,
      dryRun: true,
      observe: (paths) => seen.push(paths),
    }),
  ]);
  assert.equal(seen.length, 2);
  assert.notEqual(seen[0].listLocal, seen[1].listLocal);
  assert.notEqual(seen[0].listRemote, seen[1].listRemote);
  assert.notEqual(seen[0].dumpRemote, seen[1].dumpRemote);
  assert.equal(
    seen.some((item) => item.listRemote === '/tmp/rateguard-restore.list'),
    false,
  );
  await writeExclusiveFile(seen[0].listLocal, 'list-a\n');
  await writeExclusiveFile(seen[1].listLocal, 'list-b\n');
  await assert.rejects(
    () => writeExclusiveFile(seen[0].listLocal, 'changed\n'),
    /Refusing to overwrite/,
  );
  assert.equal(await readFile(seen[0].listLocal, 'utf8'), 'list-a\n');
  assert.equal(await readFile(seen[1].listLocal, 'utf8'), 'list-b\n');
  await rm(dir, { recursive: true, force: true });
  await rm(seen[0].listLocal, { force: true });
  await rm(seen[1].listLocal, { force: true });
});

test('exclusive restore list creation leaves a pre-existing path unchanged', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rg-restore-excl-'));
  const victim = path.join(dir, 'victim.txt');
  const existing = path.join(dir, 'preexisting.list');
  await writeFile(victim, 'keep-me');
  await writeFile(existing, 'original');
  await assert.rejects(
    () => writeExclusiveFile(existing, 'changed'),
    /Refusing to overwrite/,
  );
  assert.equal(await readFile(existing, 'utf8'), 'original');
  assert.equal(await readFile(victim, 'utf8'), 'keep-me');

  const created = path.join(dir, 'created.list');
  await writeExclusiveFile(created, 'new');
  assert.equal(await readFile(created, 'utf8'), 'new');
  await assert.rejects(() => writeExclusiveFile(created, 'other'), /Refusing to overwrite/);
  assert.equal(await readFile(created, 'utf8'), 'new');

  const linkPath = await symlinkInDir(dir, 'victim.txt', 'linked.list');
  await assert.rejects(
    () => writeExclusiveFile(linkPath, 'changed'),
    /Refusing to overwrite/,
  );
  assert.ok((await lstat(linkPath)).isSymbolicLink());
  assert.equal(await readlink(linkPath), 'victim.txt');
  assert.equal(await readFile(victim, 'utf8'), 'keep-me');
  await rm(dir, { recursive: true, force: true });
});

test('retention does not follow a symlink onto another dump in the directory', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rg-backup-link-'));
  const newest = await createBackup({
    container,
    user,
    database: sourceDb,
    backupDir: dir,
    retain: 5,
    stamp: '20240101T000000Z',
  });
  const bytes = await readFile(newest.file);
  const digest = createHash('sha256').update(bytes).digest('hex');
  async function plant(stamp) {
    const name = `rateguard-${stamp}.dump`;
    const file = path.join(dir, name);
    await writeFile(file, bytes);
    await writeFile(`${file}.sha256`, `${digest}  ${name}\n`);
    return file;
  }
  const oldest = await plant('20200101T000000Z');
  const middle = await plant('20220101T000000Z');
  const linkToNewest = await symlinkInDir(
    dir,
    'rateguard-20240101T000000Z.dump',
    'rateguard-19990101T000000Z.dump',
  );
  const linkToOldest = await symlinkInDir(
    dir,
    'rateguard-20200101T000000Z.dump',
    'rateguard-20990101T000000Z.dump',
  );
  await writeFile(
    `${linkToNewest}.sha256`,
    `${digest}  rateguard-19990101T000000Z.dump\n`,
  );
  await writeFile(
    `${linkToOldest}.sha256`,
    `${digest}  rateguard-20990101T000000Z.dump\n`,
  );

  const result = await applyRetentionFollowable(dir, 2, linkToNewest);
  assert.deepEqual(result.deleted, ['rateguard-20200101T000000Z.dump']);
  await stat(newest.file);
  await stat(middle);
  const verified = await verifyBackupFile(newest.file);
  assert.equal(verified.sha256, digest);
  await assert.rejects(() => stat(oldest));
  assert.ok((await lstat(linkToNewest)).isSymbolicLink());
  assert.ok((await lstat(linkToOldest)).isSymbolicLink());
  assert.equal(await readlink(linkToNewest), 'rateguard-20240101T000000Z.dump');
  await rm(dir, { recursive: true, force: true });
});
