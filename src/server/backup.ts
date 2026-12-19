import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

function uploadNames(directory: string) {
  if (!fs.existsSync(directory)) return [];
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  return entries.map(entry => {
    if (!entry.isFile()) throw new Error('Expected only files in uploads: ' + entry.name);
    return entry.name;
  }).sort();
}

function copyUploads(source: string, destination: string, names: string[]) {
  fs.mkdirSync(destination);
  for (const name of names) {
    fs.copyFileSync(path.join(source, name), path.join(destination, name));
  }
}

function checkDatabase(directory: string, names: string[], newSnapshot = false) {
  const db = new Database(path.join(directory, 'jenin.db'), { fileMustExist: true, readonly: !newSnapshot });
  try {
    // Keep the snapshot in one file. The app enables its normal journal when it opens a restore.
    if (newSnapshot) db.pragma('journal_mode = DELETE');
    if (db.pragma('integrity_check', { simple: true }) !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) {
      throw new Error('Database integrity check failed.');
    }
    const files = new Set(names);
    const keys = db.prepare<[], string>('SELECT display_key FROM listing_photos UNION SELECT thumb_key FROM listing_photos');
    for (const key of keys.pluck().iterate()) {
      if (!files.has(key)) throw new Error('Missing photo: ' + key);
    }
  } finally {
    db.close();
  }
}

async function digest(file: string) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function inventory(directory: string, uploads: string, names: string[]) {
  const files = [];
  for (const name of names) files.push([name, await digest(path.join(uploads, name))]);
  return JSON.stringify({ database: await digest(path.join(directory, 'jenin.db')), files });
}

export async function createBackup(db: Database.Database, uploads: string, destination: string) {
  const names = uploadNames(uploads);
  fs.mkdirSync(destination, { mode: 0o700 });
  await db.backup(path.join(destination, 'jenin.db'));
  checkDatabase(destination, names, true);
  const expected = await inventory(destination, uploads, names);
  const copies = path.join(destination, 'uploads');
  copyUploads(uploads, copies, names);
  if (await inventory(destination, copies, names) !== expected) throw new Error('Backup mismatch.');
  fs.writeFileSync(path.join(destination, 'manifest.json'), expected);
}

export async function restoreBackup(source: string, destination: string) {
  const uploads = path.join(source, 'uploads');
  const names = uploadNames(uploads);
  const expected = fs.readFileSync(path.join(source, 'manifest.json'), 'utf8');
  if (await inventory(source, uploads, names) !== expected) throw new Error('Backup mismatch.');
  checkDatabase(source, names);
  fs.mkdirSync(destination, { mode: 0o700 });
  fs.copyFileSync(path.join(source, 'jenin.db'), path.join(destination, 'jenin.db'));
  const restored = path.join(destination, 'uploads');
  copyUploads(uploads, restored, names);
  if (await inventory(destination, restored, names) !== expected) throw new Error('Restore mismatch.');
  checkDatabase(destination, names);
}
