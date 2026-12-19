import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { expect, it, onTestFinished } from 'vitest';
import { openDatabase } from '../../src/server/db/connection';
import { createBackup, restoreBackup } from '../../src/server/backup';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { seedDatabase } from '../../src/server/db/seed';

it('refuses to certify a backup when a referenced thumbnail is missing', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-photos-'));
  const { sqlite, db } = openDatabase(path.join(root, 'jenin.db'));
  onTestFinished(() => {
    sqlite.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const uploads = path.join(root, 'uploads');
  const imageStorage = new LocalDiskImageStorage(uploads);
  await seedDatabase({ sqlite, db, imageStorage });
  const key = sqlite.prepare<[], string>('SELECT thumb_key FROM listing_photos LIMIT 1').pluck().get()!;
  await imageStorage.delete(key);
  const destination = path.join(root, 'snapshot');
  await expect(createBackup(sqlite, uploads, destination)).rejects.toThrow('Missing photo: ' + key);
  expect(fs.existsSync(path.join(destination, 'manifest.json'))).toBe(false);
});

it.each(['jenin.db', 'uploads/photo.webp'])('rejects changed %s before restoring', async (name) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-backup-'));
  const { sqlite } = openDatabase(path.join(root, 'jenin.db'));
  onTestFinished(() => {
    sqlite.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const uploads = path.join(root, 'uploads');
  fs.mkdirSync(uploads);
  fs.writeFileSync(path.join(uploads, 'photo.webp'), 'original');
  const backup = path.join(root, 'snapshot');
  await createBackup(sqlite, uploads, backup);
  expect(fs.readdirSync(backup).sort()).toEqual(['jenin.db', 'manifest.json', 'uploads']);
  await expect(createBackup(sqlite, uploads, backup)).rejects.toThrow(/exist/i);
  await expect(restoreBackup(backup, root)).rejects.toThrow(/exist/i);
  fs.appendFileSync(path.join(backup, name), 'corruption');
  const target = path.join(root, 'restored');
  await expect(restoreBackup(backup, target)).rejects.toThrow(/mismatch/i);
  expect(fs.existsSync(target)).toBe(false);
});
