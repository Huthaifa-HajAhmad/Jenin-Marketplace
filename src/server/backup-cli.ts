import path from 'node:path';
import Database from 'better-sqlite3';
import { createBackup, restoreBackup } from './backup';
import { storageSettings } from './settings';

const [command, source, target] = process.argv.slice(2);
if (command === 'backup' && source && !target) {
  const directory = path.resolve(storageSettings.parse(process.env).DATA_DIR);
  const db = new Database(path.join(directory, 'jenin.db'), { readonly: true });
  await createBackup(db, path.join(directory, 'uploads'), source).finally(() => db.close());
  console.log('Verified backup at', path.resolve(source));
} else if (command === 'restore' && source && target) {
  await restoreBackup(source, target);
  console.log('Verified restore at', path.resolve(target));
} else {
  throw new Error('Use pnpm backup <new-folder> or pnpm restore <backup> <new-folder>.');
}
