import { expect, type Browser } from '@playwright/test';
import { snapshot } from '../../src/server/recovery';
import { restoreBackup } from '../../src/server/backup';
import { account } from './rehearsal';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { openDatabase } from '../../src/server/db/connection';
import { seedDatabase } from '../../src/server/db/seed';

export let origin: string;
let directory: string;
let server: ChildProcess;
let templateDir: string | null = null;

async function ensureSeededTemplate(): Promise<string> {
  if (templateDir && existsSync(templateDir)) return templateDir;
  const tpl = mkdtempSync(path.join(os.tmpdir(), 'jenin-mobile-tpl-'));
  const bundle = openDatabase(path.join(tpl, 'jenin.db'));
  const imageStorage = new LocalDiskImageStorage(path.join(tpl, 'uploads'));
  try {
    await seedDatabase({ ...bundle, imageStorage });
    bundle.sqlite.pragma('wal_checkpoint(TRUNCATE)');
  } finally {
    bundle.sqlite.close();
  }
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = path.join(tpl, `jenin.db${suffix}`);
    if (existsSync(sidecar)) rmSync(sidecar, { force: true });
  }
  templateDir = tpl;
  process.once('exit', () => {
    if (templateDir) rmSync(templateDir, { recursive: true, force: true });
  });
  return tpl;
}

export async function startStage(
  inviteOnly = false,
  staffWhatsapp?: string,
  extraEnv?: Record<string, string | undefined>,
) {
  const tpl = await ensureSeededTemplate();
  directory = mkdtempSync(path.join(os.tmpdir(), 'jenin-mobile-'));
  cpSync(tpl, directory, { recursive: true });
  await startServer(directory, inviteOnly, staffWhatsapp, extraEnv);
  return directory;
}

async function startServer(
  data: string,
  inviteOnly = false,
  staffWhatsapp?: string,
  extraEnv?: Record<string, string | undefined>,
) {
  server = spawn(process.execPath, ['dist/server/index.mjs'], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', DATA_DIR: data, NODE_ENV: 'test',
      INVITE_ONLY: String(inviteOnly), STAFF_WHATSAPP: staffWhatsapp, DEV_OTP_VISIBLE: String(!staffWhatsapp), ...extraEnv },
    windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [line] = await once(server.stdout!, 'data', { signal: AbortSignal.timeout(15000) });
  origin = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)![0];
  const health = await fetch(origin + '/api/health');
  expect(health.ok).toBe(true);
}

export async function stopServer() {
  if (server && server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
}

export async function cleanupStage() {
  await stopServer();
  if (directory) rmSync(directory, { recursive: true, force: true });
}

export async function restartAndCheck(browser: Browser) {
  await stopServer();
  const archiveRoot = mkdtempSync(path.join(os.tmpdir(), 'jenin-restart-'));
  try {
    const archive = await snapshot(directory, archiveRoot);
    const restored = path.join(archiveRoot, 'restored');
    await restoreBackup(archive, restored);
    await startServer(restored);
    const recipient = await account(browser, origin, '+970599777444');
    const outsider = await account(browser, origin, '+970599111222');
    const detail = '/api/donations/listings/lst_seed_abaya_donation';
    try {
      expect((await recipient.request.get(detail)).status()).toBe(200);
      expect((await outsider.request.get(detail)).status()).toBe(404);
      const history = await recipient.request.get('/api/donations/mine');
      expect(await history.text()).toContain('completed');
    } finally {
      await Promise.all([recipient.close(), outsider.close()]);
    }
  } finally {
    await stopServer();
    rmSync(archiveRoot, { recursive: true, force: true });
  }
}
