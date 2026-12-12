import { restoreBackup } from './lib.mjs';
import { fail, parseArgs, resolveSettings } from './cli.mjs';

const args = parseArgs(process.argv.slice(2));
if (!args.file) {
  console.error('Usage: node scripts/db/restore.mjs --file <backup.dump> [--dry-run] [--confirm DATABASE] [--replace-objects]');
  process.exitCode = 1;
} else {
  const settings = await resolveSettings(args);
  try {
    const result = await restoreBackup({
      container: settings.container,
      user: settings.user,
      database: settings.databaseFlag,
      envDatabase: settings.envDatabase,
      backupFile: args.file,
      confirm: args.confirm,
      dryRun: Boolean(args['dry-run']),
      replaceObjects: Boolean(args['replace-objects']),
    });
    console.log(`Target database: ${result.database}`);
    console.log(`Container: ${result.container}`);
    console.log(`Backup: ${result.file}`);
    console.log(`Archive entries: ${result.entries}`);
    if (result.dryRun) {
      console.log('Dry run only. No data was written.');
    } else if (result.replaceObjects) {
      console.log('Restore finished. Existing objects in the target database were replaced.');
    } else {
      console.log('Restore finished. Existing objects were left in place.');
    }
  } catch (error) {
    fail(error);
  }
}
