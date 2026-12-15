import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  open,
  readFile,
  writeFile,
  readdir,
  realpath,
  link,
  lstat,
  rm,
  stat,
  chmod,
  mkdir,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** Timestamped custom-format dumps produced by this tool. */
export const DUMP_NAME = /^rateguard-(\d{8}T\d{6}Z)\.dump$/;
const MAGIC = Buffer.from('PGDMP');
const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const CONTAINER = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

export function redact(text) {
  return String(text ?? '')
    .replace(/postgres(?:ql)?:\/\/\S+/gi, 'postgresql://***')
    .replace(/PGPASSWORD=\S+/gi, 'PGPASSWORD=***')
    .replace(/(password\s*[=:]\s*)\S+/gi, '$1***');
}

export function assertSafeIdent(name, label) {
  if (typeof name !== 'string' || !IDENT.test(name)) {
    throw new Error(
      `Refusing to use ${label}: it must be a plain PostgreSQL identifier`,
    );
  }
  return name;
}

export function assertSafeDatabaseName(name) {
  const safe = assertSafeIdent(name, 'the database name');
  if (safe === 'template0' || safe === 'template1') {
    throw new Error('Refusing to target a PostgreSQL template database');
  }
  return safe;
}

export function assertSafeContainer(name) {
  if (typeof name !== 'string' || !CONTAINER.test(name)) {
    throw new Error('Refusing to use a container name that is missing or unsafe');
  }
  return name;
}

/**
 * Target database must be explicit. Conflicting sources are a hard stop so a
 * restore cannot land on a guessed database.
 */
export function resolveTargetDatabase({ databaseFlag, envDatabase } = {}) {
  const flag = typeof databaseFlag === 'string' ? databaseFlag.trim() : '';
  const env = typeof envDatabase === 'string' ? envDatabase.trim() : '';
  if (flag && env && flag !== env) {
    throw new Error(
      'Refusing to continue: --database and POSTGRES_DB name different databases',
    );
  }
  const name = flag || env;
  if (!name) {
    throw new Error(
      'Refusing to continue: set --database or POSTGRES_DB so the target database is explicit',
    );
  }
  return assertSafeDatabaseName(name);
}

export function databaseNameFromUrl(url) {
  if (!url || typeof url !== 'string') return '';
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return '';
  }
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, '').split('/')[0] ?? '');
  return name;
}

export function timestampUtc(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function assertBackupDir(dir) {
  const resolved = path.resolve(dir);
  if (resolved === path.parse(resolved).root) {
    throw new Error('Refusing to use the filesystem root as the backup directory');
  }
  return resolved;
}

export function isInside(root, target) {
  const rel = path.relative(root, target);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out = [];
    const err = [];
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.on('error', (error) => {
      reject(new Error(redact(error.message)));
    });
    child.on('close', (code) => {
      const stderr = redact(Buffer.concat(err).toString('utf8'));
      const stdout = Buffer.concat(out).toString('utf8');
      if (code !== 0) {
        const detail = stderr
          .trim()
          .split(/\r?\n/)
          .slice(-8)
          .join('\n');
        const failure = new Error(
          detail ? `${cmd} failed (${code ?? 1})\n${detail}` : `${cmd} failed (${code ?? 1})`,
        );
        failure.stderr = stderr.trim();
        failure.exitCode = code ?? 1;
        reject(failure);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

async function assertAbsent(file, label) {
  try {
    await stat(file);
  } catch (error) {
    if (error && error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error(`Refusing to overwrite an existing ${label}`);
}

async function restrict(file, mode) {
  try {
    await chmod(file, mode);
  } catch {
    // Windows ACLs are not POSIX modes. Callers still avoid world-readable defaults
    // on platforms that honor chmod.
  }
}

function attemptToken() {
  return `${process.pid}-${randomBytes(8).toString('hex')}`;
}

async function fileIdentity(file) {
  const info = await lstat(file, { bigint: true });
  if (!info.isFile()) {
    throw new Error('Refusing to use a path that is not a regular file');
  }
  return { path: file, dev: info.dev, ino: info.ino };
}

/** Remove a file only when it is still the same regular file this process published. */
async function removeOwned(identity) {
  if (!identity) return;
  let info;
  try {
    info = await lstat(identity.path, { bigint: true });
  } catch {
    return;
  }
  if (!info.isFile() || info.dev !== identity.dev || info.ino !== identity.ino) return;
  await rm(identity.path, { force: false });
}

/** Remove a partial path only when it is a regular file. Never follow a symlink. */
async function removeRegularFile(file) {
  let info;
  try {
    info = await lstat(file);
  } catch {
    return;
  }
  if (!info.isFile()) return;
  await rm(file, { force: false });
}

/**
 * Publish by hard link so the new name appears only when the bytes are complete
 * and an existing name is left untouched (EEXIST).
 */
async function publishExclusive(from, to) {
  try {
    await link(from, to);
  } catch (error) {
    if (error && error.code === 'EEXIST') {
      throw new Error('Refusing to overwrite an existing backup file');
    }
    throw error;
  }
  const identity = await fileIdentity(to);
  await removeRegularFile(from);
  return identity;
}

/** Per-invocation container and host paths. Callers must not reuse them. */
export function allocateRestorePaths(basename) {
  if (!DUMP_NAME.test(basename)) {
    throw new Error('Refusing to restore a file that is not a rateguard-*.dump backup');
  }
  const token = attemptToken();
  return {
    dumpRemote: `/tmp/rateguard-restore-${token}.dump`,
    listRemote: `/tmp/rateguard-restore-${token}.list`,
    listLocal: path.join(os.tmpdir(), `rateguard-restore-${token}.list`),
  };
}

/** Create a new file. A pre-existing file or symlink is left unchanged. */
export async function writeExclusiveFile(file, contents) {
  try {
    await lstat(file);
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error;
    try {
      await writeFile(file, contents, { mode: 0o600, flag: 'wx' });
    } catch (writeError) {
      if (writeError && writeError.code === 'EEXIST') {
        throw new Error('Refusing to overwrite an existing restore list file');
      }
      throw writeError;
    }
    return;
  }
  throw new Error('Refusing to overwrite an existing restore list file');
}

export async function sha256File(file) {
  const data = await readFile(file);
  return createHash('sha256').update(data).digest('hex');
}

export async function verifyBackupFile(file) {
  const info = await stat(file);
  if (!info.isFile() || info.size <= 0) {
    throw new Error('Backup file is missing or empty');
  }
  const handle = await open(file, 'r');
  try {
    const header = Buffer.alloc(5);
    const { bytesRead } = await handle.read(header, 0, 5, 0);
    if (bytesRead < 5 || !header.subarray(0, 5).equals(MAGIC)) {
      throw new Error('Backup file is not a PostgreSQL custom-format dump');
    }
  } finally {
    await handle.close();
  }
  const sidecar = `${file}.sha256`;
  let recorded;
  try {
    recorded = (await readFile(sidecar, 'utf8')).trim().split(/\s+/)[0];
  } catch {
    throw new Error('Backup checksum file is missing');
  }
  if (!/^[a-f0-9]{64}$/i.test(recorded ?? '')) {
    throw new Error('Backup checksum file is invalid');
  }
  const actual = await sha256File(file);
  if (actual.toLowerCase() !== recorded.toLowerCase()) {
    throw new Error('Backup checksum does not match the dump file');
  }
  return { bytes: info.size, sha256: actual };
}

function isRestoreEntry(line) {
  const trimmed = line.trim();
  return trimmed.length > 0 && !trimmed.startsWith(';');
}

/** Skip the default public schema, which already exists on an empty database. */
export function filterRestoreList(listText) {
  return listText
    .split(/\r?\n/)
    .filter((line) => {
      if (!isRestoreEntry(line)) return true;
      return !/ SCHEMA - public(?: |$)/.test(line) && !/ COMMENT - SCHEMA public(?: |$)/.test(line);
    })
    .join('\n');
}

async function listArchive(container, remotePath) {
  const listed = await run('docker', [
    'exec',
    container,
    'pg_restore',
    '--list',
    remotePath,
  ]);
  const filtered = filterRestoreList(listed.stdout);
  const entries = filtered.split(/\r?\n/).filter(isRestoreEntry).length;
  if (entries < 1) {
    throw new Error('Backup archive has no restore entries');
  }
  return { entries, listText: filtered.endsWith('\n') ? filtered : `${filtered}\n` };
}

async function removeRemote(container, remotePath) {
  await run('docker', ['exec', container, 'rm', '-f', remotePath]).catch(() => {});
}

function validateRetention(retain) {
  const keep = Number(retain);
  if (!Number.isInteger(keep) || keep < 1) {
    throw new Error('Backup retention must be an integer greater than or equal to 1');
  }
  return keep;
}

/**
 * pg_dump -Fc inside the Compose Postgres container, then checksum and retain.
 * Retention runs only after the new dump is verified. Publication is an exclusive
 * hard link, so a concurrent attempt cannot overwrite or delete a published dump.
 * `beforeDump` is a test hook; production callers omit it.
 */
export async function createBackup({
  container,
  user,
  database,
  backupDir,
  retain = 14,
  stamp = timestampUtc(),
  beforeDump,
} = {}) {
  const safeContainer = assertSafeContainer(container);
  const safeUser = assertSafeIdent(user, 'the PostgreSQL user');
  const safeDb = assertSafeDatabaseName(database);
  const keep = validateRetention(retain);
  if (!DUMP_NAME.test(`rateguard-${stamp}.dump`)) {
    throw new Error('Refusing to use an unsafe backup timestamp');
  }
  const dir = assertBackupDir(backupDir);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await restrict(dir, 0o700);

  const token = attemptToken();
  const base = `rateguard-${stamp}.dump`;
  const finalPath = path.join(dir, base);
  const partialPath = path.join(dir, `${base}.partial-${token}`);
  const checksumPartial = `${partialPath}.sha256`;
  // Early check only. Concurrent publication is refused by publishExclusive.
  await assertAbsent(finalPath, 'backup file');
  await assertAbsent(`${finalPath}.sha256`, 'backup checksum');

  const remote = `/tmp/rateguard-${stamp}-${token}.dump`;
  const owned = [];
  try {
    if (typeof beforeDump === 'function') await beforeDump();
    await run('docker', [
      'exec',
      safeContainer,
      'pg_dump',
      '-U',
      safeUser,
      '-Fc',
      '--no-password',
      '-f',
      remote,
      safeDb,
    ]);
    await listArchive(safeContainer, remote);
    await run('docker', ['cp', `${safeContainer}:${remote}`, partialPath]);
    const remoteSize = Number(
      (
        await run('docker', ['exec', safeContainer, 'stat', '-c', '%s', remote])
      ).stdout.trim(),
    );
    const localInfo = await lstat(partialPath);
    if (!localInfo.isFile() || localInfo.size <= 0 || localInfo.size !== remoteSize) {
      throw new Error('Backup copy is empty or incomplete');
    }
    const header = await open(partialPath, 'r');
    try {
      const magic = Buffer.alloc(5);
      await header.read(magic, 0, 5, 0);
      if (!magic.equals(MAGIC)) {
        throw new Error('Backup copy is not a PostgreSQL custom-format dump');
      }
    } finally {
      await header.close();
    }
    const digest = await sha256File(partialPath);
    await writeFile(checksumPartial, `${digest}  ${base}\n`, { mode: 0o600, flag: 'wx' });
    await restrict(partialPath, 0o600);
    await restrict(checksumPartial, 0o600);
    owned.push(await publishExclusive(partialPath, finalPath));
    owned.push(await publishExclusive(checksumPartial, `${finalPath}.sha256`));
    await verifyBackupFile(finalPath);
  } catch (error) {
    await removeRegularFile(partialPath);
    await removeRegularFile(checksumPartial);
    for (const identity of owned) {
      await removeOwned(identity);
    }
    await removeRemote(safeContainer, remote);
    throw error;
  }
  await removeRemote(safeContainer, remote);

  const retention = await applyRetention(dir, keep);
  const verified = await verifyBackupFile(finalPath);
  return {
    file: finalPath,
    sha256: verified.sha256,
    database: safeDb,
    container: safeContainer,
    deleted: retention.deleted,
  };
}

/**
 * Delete older verified dumps in the backup directory only.
 * Never follows symlinks, never deletes the last valid backup, and never deletes
 * a path that was replaced with a different file between listing and removal.
 */
export async function applyRetention(backupDir, retain) {
  const keep = validateRetention(retain);
  const root = await realpath(assertBackupDir(backupDir));
  const names = await readdir(root);
  const valid = [];
  for (const name of names) {
    const match = DUMP_NAME.exec(name);
    if (!match) continue;
    const candidate = path.join(root, name);
    let info;
    try {
      info = await lstat(candidate, { bigint: true });
    } catch {
      continue;
    }
    if (!info.isFile()) continue;
    let real;
    try {
      real = await realpath(candidate);
    } catch {
      continue;
    }
    if (!isInside(root, real) || path.basename(real) !== name) continue;
    try {
      await verifyBackupFile(candidate);
    } catch {
      continue;
    }
    valid.push({
      stamp: match[1],
      candidate,
      real,
      name,
      dev: info.dev,
      ino: info.ino,
    });
  }
  valid.sort((a, b) => (a.stamp < b.stamp ? 1 : a.stamp > b.stamp ? -1 : 0));
  if (valid.length <= keep) return { deleted: [] };
  const extra = valid.slice(keep);
  if (valid.length - extra.length < 1) return { deleted: [] };
  const deleted = [];
  for (const item of extra) {
    let info;
    try {
      info = await lstat(item.candidate, { bigint: true });
    } catch {
      continue;
    }
    if (!info.isFile() || info.dev !== item.dev || info.ino !== item.ino) continue;
    let again;
    try {
      again = await realpath(item.candidate);
    } catch {
      continue;
    }
    if (again !== item.real || !isInside(root, again) || path.basename(again) !== item.name) {
      continue;
    }
    await rm(item.candidate, { force: false });
    const checksum = `${item.candidate}.sha256`;
    try {
      const checksumInfo = await lstat(checksum);
      if (checksumInfo.isFile()) {
        const checksumReal = await realpath(checksum);
        if (
          isInside(root, checksumReal) &&
          path.basename(checksumReal) === `${item.name}.sha256`
        ) {
          await rm(checksum, { force: false });
        }
      }
    } catch {
      // Checksum already gone.
    }
    deleted.push(item.name);
  }
  return { deleted };
}

/**
 * Validate a dump, then optionally restore it with pg_restore.
 * Never creates or drops a database. Object replacement requires --replace-objects
 * plus --confirm equal to the target database name. Dry-run only lists the archive.
 */
export async function restoreBackup({
  container,
  user,
  database,
  envDatabase,
  backupFile,
  confirm,
  dryRun = false,
  replaceObjects = false,
  observe,
} = {}) {
  const safeDb = resolveTargetDatabase({
    databaseFlag: database,
    envDatabase,
  });
  const safeContainer = assertSafeContainer(container);
  const safeUser = assertSafeIdent(user, 'the PostgreSQL user');
  const dumpPath = path.resolve(backupFile);
  await verifyBackupFile(dumpPath);

  if (!dryRun && confirm !== safeDb) {
    throw new Error(
      `Refusing to restore into database "${safeDb}" on container "${safeContainer}". Re-run with --confirm ${safeDb} after stopping writers. This tool never drops a database.`,
    );
  }

  const baseName = path.basename(dumpPath);
  if (!DUMP_NAME.test(baseName)) {
    throw new Error('Refusing to restore a file that is not a rateguard-*.dump backup');
  }
  const paths = allocateRestorePaths(baseName);
  let listIdentity = null;
  try {
    if (typeof observe === 'function') {
      observe({
        listLocal: paths.listLocal,
        listRemote: paths.listRemote,
        dumpRemote: paths.dumpRemote,
      });
    }
    await run('docker', ['cp', dumpPath, `${safeContainer}:${paths.dumpRemote}`]);
    const listed = await listArchive(safeContainer, paths.dumpRemote);
    if (dryRun) {
      return {
        dryRun: true,
        database: safeDb,
        container: safeContainer,
        file: dumpPath,
        entries: listed.entries,
        replaceObjects: false,
      };
    }
    await writeExclusiveFile(paths.listLocal, listed.listText);
    try {
      listIdentity = await fileIdentity(paths.listLocal);
    } catch (error) {
      await removeRegularFile(paths.listLocal);
      throw error;
    }
    await run('docker', ['cp', paths.listLocal, `${safeContainer}:${paths.listRemote}`]);
    const args = [
      'exec',
      safeContainer,
      'pg_restore',
      '-U',
      safeUser,
      '-d',
      safeDb,
      '--exit-on-error',
      '--no-owner',
      '--no-acl',
      '--no-password',
      '--use-list',
      paths.listRemote,
    ];
    if (replaceObjects) {
      args.push('--clean', '--if-exists');
    }
    args.push(paths.dumpRemote);
    await run('docker', args);
    return {
      dryRun: false,
      database: safeDb,
      container: safeContainer,
      file: dumpPath,
      entries: listed.entries,
      replaceObjects: Boolean(replaceObjects),
    };
  } finally {
    await removeOwned(listIdentity);
    await removeRemote(safeContainer, paths.listRemote);
    await removeRemote(safeContainer, paths.dumpRemote);
  }
}
