import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import { type AppDependencies } from '../context';


export const lastBackupByDb = new WeakMap<Database.Database, string>();

let cachedAppVersion: string | null = null;
export function readAppVersion(): string {
  if (cachedAppVersion) return cachedAppVersion;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as {
      version?: string;
    };
    cachedAppVersion = pkg.version || '0.1.0';
  } catch {
    cachedAppVersion = '0.1.0';
  }
  return cachedAppVersion;
}

export function resolveDataDir(deps: AppDependencies): string | null {
  if (deps.config?.dataDir) return deps.config.dataDir;
  if (deps.sqlite.name && deps.sqlite.name !== ':memory:') {
    return path.dirname(deps.sqlite.name);
  }
  return null;
}

export function resolveLastBackupAt(deps: AppDependencies, dataDir: string | null): string | null {
  const inMemory = lastBackupByDb.get(deps.sqlite);
  if (inMemory) return inMemory;
  if (!dataDir) return null;
  try {
    const val = fs.readFileSync(path.join(dataDir, '.last-backup-at'), 'utf8').trim();
    return val || null;
  } catch {
    return null;
  }
}

export async function computeDirectoryBytes(dirPath: string): Promise<number | null> {
  try {
    const stat = await fsp.stat(dirPath);
    if (!stat.isDirectory()) return 0;
  } catch {
    return 0;
  }
  try {
    let total = 0;
    const entries = await fsp.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        total += (await computeDirectoryBytes(fullPath)) ?? 0;
      } else if (entry.isFile()) {
        const st = await fsp.stat(fullPath);
        total += st.size;
      }
    }
    return total;
  } catch {
    return null;
  }
}

export async function computeDbSizeBytes(deps: AppDependencies, dataDir: string | null): Promise<number> {
  const basePath =
    deps.sqlite.name && deps.sqlite.name !== ':memory:'
      ? deps.sqlite.name
      : dataDir
        ? path.join(dataDir, 'jenin.db')
        : null;
  if (!basePath) return 0;
  let total = 0;
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      const st = await fsp.stat(basePath + suffix);
      total += st.size;
    } catch {
      // File may not exist
    }
  }
  return total;
}

export function scalarCount(sqlite: Database.Database, sqlText: string, ...args: unknown[]): number {
  const value = sqlite.prepare(sqlText).pluck().get(...args);
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export const ALLOWED_MODERATION_STATUSES = new Set([
  'pending_review',
  'active',
  'rejected',
  'archived',
] as const);
