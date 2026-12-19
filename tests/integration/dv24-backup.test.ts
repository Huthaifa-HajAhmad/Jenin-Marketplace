import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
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
  const archive = path.join(root, 'complete');
  await createBackup(sqlite, uploads, archive);
  fs.unlinkSync(path.join(archive, 'uploads', key));
  const manifest = path.join(archive, 'manifest.json');
  const records = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  records.files = records.files.filter(([name]: string[]) => name !== key);
  fs.writeFileSync(manifest, JSON.stringify(records));
  const restored = path.join(root, 'restored');
  await expect(restoreBackup(archive, restored)).rejects.toThrow('Missing photo: ' + key);
  expect(fs.existsSync(restored)).toBe(false);
  await imageStorage.delete(key);
  const destination = path.join(root, 'snapshot');
  await expect(createBackup(sqlite, uploads, destination)).rejects.toThrow('Missing photo: ' + key);
  expect(fs.existsSync(path.join(destination, 'manifest.json'))).toBe(false);
});

it('backs up the configured directory and restores files through the CLI', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-cli-'));
  onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
  const data = path.join(root, 'sample data');
  const backup = path.join(root, 'backup');
  const restored = path.join(root, 'restore');
  const run = (DATA_DIR: string, ...args: string[]) => spawnSync(process.execPath,
    ['--import', 'tsx', 'src/server/backup-cli.ts', ...args],
    { encoding: 'utf8', env: { ...process.env, DATA_DIR }, timeout: 10000 });
  expect(run(data, 'restore', backup).stderr).toContain('Use pnpm backup');
  expect(run('   ', 'backup', backup).stderr).toContain('DATA_DIR');
  expect(run(data, 'backup', backup).status).toBe(1);
  expect(fs.existsSync(data)).toBe(false);
  openDatabase(path.join(data, 'jenin.db')).sqlite.close();
  fs.mkdirSync(path.join(data, 'uploads'));
  fs.writeFileSync(path.join(data, 'uploads', 'photo.webp'), 'sample');
  const saved = run('  ' + data + '  ', 'backup', backup);
  expect(saved.status, saved.stderr).toBe(0);
  expect(saved.stdout).toContain('Verified backup');
  const result = run(data, 'restore', backup, restored);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('Verified restore');
  expect(fs.readFileSync(path.join(restored, 'uploads', 'photo.webp'), 'utf8')).toBe('sample');
  expect(fs.existsSync(path.join(restored, 'jenin.db'))).toBe(true);
  expect(run(data, 'restore', backup, restored).status).toBe(1);
}, 30000);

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
