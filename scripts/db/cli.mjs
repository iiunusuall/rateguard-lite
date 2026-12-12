import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { databaseNameFromUrl } from './lib.mjs';

export const repoRoot = path.resolve(import.meta.dirname, '../..');

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      out._.push(token);
      continue;
    }
    const key = token.slice(2);
    if (key === 'dry-run' || key === 'replace-objects') {
      out[key] = true;
      continue;
    }
    const value = argv[i + 1];
    if (!value || value.startsWith('--')) {
      throw new Error(`Missing value for --${key}`);
    }
    out[key] = value;
    i += 1;
  }
  return out;
}

async function readDotEnv(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return {};
  }
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key === 'POSTGRES_DB' || key === 'POSTGRES_USER' || key === 'DATABASE_URL') {
      values[key] = value;
    }
  }
  return values;
}

/**
 * Resolve connection settings without ever returning the password or full URL.
 */
export async function resolveSettings(args) {
  const fileEnv = await readDotEnv(path.join(repoRoot, '.env'));
  const envDatabase = process.env.POSTGRES_DB || fileEnv.POSTGRES_DB || '';
  const urlDatabase = databaseNameFromUrl(
    process.env.DATABASE_URL || fileEnv.DATABASE_URL || '',
  );
  // An explicit --database is the target. Otherwise POSTGRES_DB and the database
  // name in DATABASE_URL must agree when both are present.
  const conflict =
    !args.database && envDatabase && urlDatabase && envDatabase !== urlDatabase;
  return {
    databaseFlag: conflict ? envDatabase : args.database || envDatabase || urlDatabase,
    envDatabase: conflict ? urlDatabase : '',
    user: args.user || process.env.POSTGRES_USER || fileEnv.POSTGRES_USER || 'rateguard',
    container:
      args.container || process.env.POSTGRES_CONTAINER || 'rateguard-postgres',
    backupDir:
      args.dir || process.env.RATEGUARD_BACKUP_DIR || path.join(repoRoot, 'backups'),
    retain: args.retain || process.env.RATEGUARD_BACKUP_RETAIN || '14',
  };
}

export function fail(error) {
  const message = error instanceof Error ? error.message : 'Backup command failed';
  console.error(message);
  if (error && error.stderr) console.error(error.stderr);
  process.exitCode = 1;
}
