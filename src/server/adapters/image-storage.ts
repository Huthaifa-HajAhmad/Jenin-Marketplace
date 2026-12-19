import fs from 'node:fs/promises';
import path from 'node:path';

export interface StoredImageObject {
  data: Buffer;
  contentType: string;
}

export interface ImageStorageProvider {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<StoredImageObject | null>;
  delete(key: string): Promise<void>;
}

const SAFE_KEY_RE = /^[a-zA-Z0-9._-]+$/;

function contentTypeFromKey(key: string): string {
  if (key.endsWith('.webp')) return 'image/webp';
  if (key.endsWith('.jpg') || key.endsWith('.jpeg')) return 'image/jpeg';
  if (key.endsWith('.png')) return 'image/png';
  return 'application/octet-stream';
}

export class LocalDiskImageStorage implements ImageStorageProvider {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  private resolveSafePath(key: string): string {
    if (!SAFE_KEY_RE.test(key) || key.includes('..')) {
      throw new Error('Invalid storage key');
    }
    const target = path.resolve(this.baseDir, key);
    if (!target.startsWith(this.baseDir + path.sep) && target !== this.baseDir) {
      throw new Error('Invalid storage path');
    }
    return target;
  }

  async put(key: string, data: Buffer): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true });
    const target = this.resolveSafePath(key);
    await fs.writeFile(target, data);
  }

  async get(key: string): Promise<StoredImageObject | null> {
    const target = this.resolveSafePath(key);
    try {
      const data = await fs.readFile(target);
      return {
        data,
        contentType: contentTypeFromKey(key),
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    const target = this.resolveSafePath(key);
    try {
      await fs.unlink(target);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
  }
}
