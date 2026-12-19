import { spawnSync } from 'node:child_process';
import { expect, it, onTestFinished } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/server/db/connection';
import { snapshot, checkRecovery } from '../../src/server/recovery';

it('only reports a recent recoverable snapshot as healthy', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-check-'));
  onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
  const data = path.join(root, 'data');
  openDatabase(path.join(data, 'jenin.db')).sqlite.close();
  await expect(checkRecovery(root)).rejects.toThrow('Missing');
  const directory = await snapshot(data, root);
  await expect(checkRecovery(root)).resolves.toBe(directory);
  await expect(checkRecovery(root, Date.now() + 26 * 3600000)).rejects.toThrow('overdue');
  await expect(checkRecovery(root, Date.now() - 3600000)).rejects.toThrow('invalid clock');
  const manifest = path.join(directory, 'manifest.json');
  const contents = fs.readFileSync(manifest);
  fs.unlinkSync(manifest);
  await expect(checkRecovery(root)).rejects.toThrow('manifest.json');
  fs.writeFileSync(manifest, contents);
  fs.appendFileSync(path.join(directory, 'jenin.db'), 'damage');
  await expect(checkRecovery(root)).rejects.toThrow('mismatch');
});

it('keeps the last verified snapshot available during and after a failed backup', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-snapshot-'));
  onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
  const data = path.join(root, 'data');
  const { sqlite } = openDatabase(path.join(data, 'jenin.db'));
  sqlite.close();
  const previous = await snapshot(data, root);
  const broken = openDatabase(path.join(data, 'jenin.db')).sqlite;
  broken.exec('DROP TABLE listing_photos');
  broken.close();
  const failure = expect(snapshot(data, root)).rejects.toThrow('listing_photos');
  expect.soft(fs.readdirSync(root).filter(name => name.startsWith('snapshot-'))).toEqual([path.basename(previous)]);
  await failure;
  expect(fs.readdirSync(root).sort()).toEqual(['data', path.basename(previous)]);
  await expect(checkRecovery(root)).resolves.toBe(previous);
});

it('runs recovery commands only against a separate absolute directory', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-recovery-cli-'));
  onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
  const data = path.join(root, 'data');
  const uploads = path.join(data, 'uploads');
  const alias = path.join(root, 'alias');
  const backups = path.join(root, 'backups');
  openDatabase(path.join(data, 'jenin.db')).sqlite.close();
  fs.mkdirSync(uploads);
  fs.mkdirSync(backups);
  fs.symlinkSync(uploads, alias, 'junction');
  const run = (action: string, target: string) => spawnSync(process.execPath,
    ['--import', 'tsx', 'src/server/recovery-cli.ts', action, target],
    { env: { ...process.env, DATA_DIR: data }, encoding: 'utf8', windowsHide: true });
  expect(run('once', 'relative').stderr).toContain('absolute');
  for (const target of [process.cwd(), data, uploads, alias]) {
    const rejected = run('check', target);
    expect(rejected.status).toBe(1);
    expect(rejected.stderr).toContain('Unsafe backup directory');
  }
  expect(run('once', alias).status).toBe(1);
  expect(fs.readdirSync(uploads)).toEqual([]);
  expect(run('once', backups).status).toBe(0);
  expect(run('check', backups).status).toBe(0);
  fs.unlinkSync(path.join(backups, fs.readdirSync(backups)[0]!, 'manifest.json'));
  expect(run('check', backups).status).toBe(1);
}, 30000);
