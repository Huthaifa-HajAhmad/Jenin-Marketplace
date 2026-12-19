import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createBackup, restoreBackup } from './backup';

async function rehearseRestore(root: string, archive: string) {
  const scratch = fs.mkdtempSync(path.join(root, '.restore-'));
  try {
    await restoreBackup(archive, path.join(scratch, 'copy'));
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

export async function snapshot(data: string, root: string) {
  const directory = path.join(root, 'snapshot-' + Date.now());
  const scratch = fs.mkdtempSync(path.join(root, '.snapshot-'));
  const archive = path.join(scratch, 'archive');
  try {
    const db = new Database(path.join(data, 'jenin.db'), { readonly: true, fileMustExist: true });
    try {
      await createBackup(db, path.join(data, 'uploads'), archive);
    } finally {
      db.close();
    }
    await rehearseRestore(root, archive);
    // Publish only verified backups so a concurrent check still sees the last good copy.
    fs.renameSync(archive, directory);
    return directory;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

export async function checkRecovery(root: string, now = Date.now()) {
  const latest = fs.readdirSync(root).filter(name => /^snapshot-\d{13}$/.test(name)).sort().at(-1);
  if (!latest) throw new Error('Missing scheduled snapshot.');
  const age = now - Number(latest.slice('snapshot-'.length));
  if (age < 0 || age > 25 * 3600000) throw new Error('Snapshot overdue or invalid clock.');
  const directory = path.join(root, latest);
  await rehearseRestore(root, directory);
  return directory;
}
