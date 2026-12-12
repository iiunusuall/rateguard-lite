import { createBackup, resolveTargetDatabase } from './lib.mjs';
import { fail, parseArgs, resolveSettings } from './cli.mjs';

const args = parseArgs(process.argv.slice(2));
const settings = await resolveSettings(args);

try {
  const database = resolveTargetDatabase({
    databaseFlag: settings.databaseFlag,
    envDatabase: settings.envDatabase,
  });
  const result = await createBackup({
    container: settings.container,
    user: settings.user,
    database,
    backupDir: settings.backupDir,
    retain: Number(settings.retain),
  });
  console.log(`Backup written: ${result.file}`);
  console.log(`SHA-256: ${result.sha256}`);
  console.log(`Database: ${result.database}`);
  console.log(`Container: ${result.container}`);
  if (result.deleted.length > 0) {
    console.log(`Retention removed: ${result.deleted.join(', ')}`);
  }
} catch (error) {
  fail(error);
}
