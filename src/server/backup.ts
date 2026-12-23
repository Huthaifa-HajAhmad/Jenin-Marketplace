import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import Database from 'better-sqlite3';
import { extractTarGzToDirectory, packDirectoryToTarGzFile } from './tar-gz';

function uploadNames(directory: string) {
  if (!fs.existsSync(directory)) return [];
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  return entries.map(entry => {
    if (!entry.isFile()) throw new Error('Expected only files in uploads: ' + entry.name);
    return entry.name;
  }).sort();
}

function copyUploads(source: string, destination: string, names: string[], ignoreMissing = false): string[] {
  fs.mkdirSync(destination);
  const copied: string[] = [];
  for (const name of names) {
    try {
      fs.copyFileSync(path.join(source, name), path.join(destination, name));
      copied.push(name);
    } catch (err) {
      if (ignoreMissing && err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
        continue;
      }
      throw err;
    }
  }
  return copied;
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
  fs.mkdirSync(destination, { mode: 0o700 });
  // Snapshot SQLite before listing uploads so photos uploaded during backup are captured.
  await db.backup(path.join(destination, 'jenin.db'));
  const names = uploads ? uploadNames(uploads) : [];
  const copies = path.join(destination, 'uploads');
  const copiedNames = uploads ? copyUploads(uploads, copies, names, true) : (fs.mkdirSync(copies), []);
  checkDatabase(destination, copiedNames, true);
  const expected = await inventory(destination, copies, copiedNames);
  fs.writeFileSync(path.join(destination, 'manifest.json'), expected);
}

export async function createBackupArchive(db: Database.Database, uploads: string): Promise<Buffer> {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-archive-'));
  const snapshotDir = path.join(tempRoot, 'snapshot');
  const archiveFile = path.join(tempRoot, 'backup.tar.gz');
  try {
    await createBackup(db, uploads, snapshotDir);
    await packDirectoryToTarGzFile(snapshotDir, archiveFile);
    return fs.readFileSync(archiveFile);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

export async function createBackupArchiveStream(
  db: Database.Database,
  uploads: string,
): Promise<{ stream: ReadableStream<Uint8Array>; cleanup: () => void }> {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-archive-stream-'));
  const snapshotDir = path.join(tempRoot, 'snapshot');
  const archiveFile = path.join(tempRoot, 'backup.tar.gz');
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  };
  try {
    await createBackup(db, uploads, snapshotDir);
    await packDirectoryToTarGzFile(snapshotDir, archiveFile);
    const nodeStream = fs.createReadStream(archiveFile);
    nodeStream.once('close', cleanup);
    nodeStream.once('error', cleanup);
    return {
      stream: Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>,
      cleanup,
    };
  } catch (err) {
    cleanup();
    throw err;
  }
}

export async function restoreBackup(source: string, destination: string) {
  const stat = fs.statSync(source);
  if (stat.isFile()) {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-restore-'));
    const extracted = path.join(tempRoot, 'snapshot');
    try {
      await extractTarGzToDirectory(source, extracted);
      await restoreBackupFromDirectory(extracted, destination);
      return;
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }
  await restoreBackupFromDirectory(source, destination);
}

async function restoreBackupFromDirectory(source: string, destination: string) {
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
