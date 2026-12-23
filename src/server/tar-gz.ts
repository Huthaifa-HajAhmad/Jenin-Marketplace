import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip, gunzipSync } from 'node:zlib';

const BLOCK_SIZE = 512;
const MAX_EXTRACT_BYTES = 256 * 1024 * 1024;

function writeOctal(buf: Buffer, offset: number, length: number, value: number): void {
  const octal = Math.max(0, Math.floor(value)).toString(8).padStart(length - 1, '0');
  if (octal.length >= length) {
    throw new Error('Tar field overflow.');
  }
  buf.write(octal, offset, length - 1, 'ascii');
  buf[offset + length - 1] = 0;
}

function splitTarPath(relPath: string): { name: string; prefix: string } {
  const normalized = relPath.split(path.sep).join('/');
  if (Buffer.byteLength(normalized, 'utf8') <= 100) {
    return { name: normalized, prefix: '' };
  }
  const parts = normalized.split('/');
  for (let i = parts.length - 1; i >= 1; i -= 1) {
    const prefix = parts.slice(0, i).join('/');
    const name = parts.slice(i).join('/');
    if (Buffer.byteLength(name, 'utf8') <= 100 && Buffer.byteLength(prefix, 'utf8') <= 155) {
      return { name, prefix };
    }
  }
  throw new Error(`Archive path too long: ${normalized}`);
}

function createHeader(relPath: string, size: number, mtimeMs: number, typeflag: '0' | '5'): Buffer {
  const header = Buffer.alloc(BLOCK_SIZE, 0);
  const { name, prefix } = splitTarPath(relPath);
  header.write(name, 0, 100, 'utf8');
  writeOctal(header, 100, 8, typeflag === '5' ? 0o755 : 0o644);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, Math.floor(mtimeMs / 1000));
  header.fill(0x20, 148, 156);
  header[156] = typeflag.charCodeAt(0);
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  if (prefix) {
    header.write(prefix, 345, 155, 'utf8');
  }
  let checksum = 0;
  for (let i = 0; i < BLOCK_SIZE; i += 1) checksum += header[i]!;
  const sumText = checksum.toString(8).padStart(6, '0');
  header.write(sumText, 148, 6, 'ascii');
  header[154] = 0;
  header[155] = 0x20;
  return header;
}

async function collectFiles(rootDir: string, currentDir = rootDir): Promise<string[]> {
  const entries = (await fs.readdir(currentDir, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const results: string[] = [];
  for (const entry of entries) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectFiles(rootDir, full)));
    } else if (entry.isFile()) {
      results.push(full);
    } else {
      throw new Error(`Unsupported entry in backup directory: ${entry.name}`);
    }
  }
  return results;
}

async function* tarEntriesGenerator(root: string, files: string[]): AsyncGenerator<Buffer> {
  for (const fullPath of files) {
    const rel = path.relative(root, fullPath).split(path.sep).join('/');
    const stat = await fs.stat(fullPath);
    yield createHeader(rel, stat.size, stat.mtimeMs, '0');
    const reader = fsSync.createReadStream(fullPath);
    for await (const chunk of reader) {
      yield chunk as Buffer;
    }
    const remainder = stat.size % BLOCK_SIZE;
    if (remainder !== 0) {
      yield Buffer.alloc(BLOCK_SIZE - remainder, 0);
    }
  }
  yield Buffer.alloc(BLOCK_SIZE * 2, 0);
}

export async function packDirectoryToTarGzFile(sourceDir: string, outputFilePath: string): Promise<void> {
  const root = path.resolve(sourceDir);
  const files = await collectFiles(root);
  await pipeline(
    Readable.from(tarEntriesGenerator(root, files)),
    createGzip({ level: 6 }),
    fsSync.createWriteStream(outputFilePath),
  );
}

export async function packDirectoryToTarGz(sourceDir: string): Promise<Buffer> {
  const os = await import('node:os');
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jenin-targz-'));
  const tempFile = path.join(tempDir, 'archive.tar.gz');
  try {
    await packDirectoryToTarGzFile(sourceDir, tempFile);
    return await fs.readFile(tempFile);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function readCString(buf: Buffer, offset: number, length: number): string {
  const slice = buf.subarray(offset, offset + length);
  const zero = slice.indexOf(0);
  return slice.subarray(0, zero === -1 ? slice.length : zero).toString('utf8');
}

function parseOctal(buf: Buffer, offset: number, length: number): number {
  const text = readCString(buf, offset, length).trim();
  if (!text) return 0;
  if (!/^[0-7]+$/.test(text)) {
    throw new Error('Invalid octal value in tar header.');
  }
  return Number.parseInt(text, 8);
}

function verifyHeaderChecksum(header: Buffer): void {
  const expected = parseOctal(header, 148, 8);
  let actual = 0;
  for (let i = 0; i < BLOCK_SIZE; i += 1) {
    actual += i >= 148 && i < 156 ? 0x20 : header[i]!;
  }
  if (actual !== expected) {
    throw new Error('Invalid tar header checksum.');
  }
}

function validateSafeRelativePath(rawPath: string): string {
  if (!rawPath || rawPath.includes('\0') || rawPath.includes('\\')) {
    throw new Error('Unsafe path inside tar archive.');
  }
  if (rawPath.startsWith('/') || /^[A-Za-z]:/.test(rawPath)) {
    throw new Error('Absolute path rejected inside tar archive.');
  }
  const trimmed = rawPath.replace(/\/+$/, '');
  const segments = trimmed.split('/');
  if (segments.length === 0 || segments.some((seg) => !seg || seg === '.' || seg === '..')) {
    throw new Error('Path traversal rejected inside tar archive.');
  }
  return segments.join(path.sep);
}

export async function extractTarGzToDirectory(archive: Buffer | string, destDir: string): Promise<void> {
  const gzBytes = typeof archive === 'string' ? await fs.readFile(archive) : archive;
  const tar = gunzipSync(gzBytes, { maxOutputLength: MAX_EXTRACT_BYTES });
  const destRoot = path.resolve(destDir);
  await fs.mkdir(destRoot, { recursive: true, mode: 0o700 });
  const seenPaths = new Set<string>();

  let offset = 0;
  while (offset + BLOCK_SIZE <= tar.length) {
    const header = tar.subarray(offset, offset + BLOCK_SIZE);
    if (header.every((byte) => byte === 0)) break;
    verifyHeaderChecksum(header);

    const typeflag = header[156] === 0 ? '0' : String.fromCharCode(header[156]!);
    if (typeflag !== '0' && typeflag !== '5') {
      throw new Error(`Unsupported tar entry type: ${typeflag}`);
    }

    const name = readCString(header, 0, 100);
    const prefix = readCString(header, 345, 155);
    const combined = prefix ? `${prefix}/${name}` : name;
    const safeRel = validateSafeRelativePath(combined);
    if (seenPaths.has(safeRel)) {
      throw new Error(`Duplicate entry in tar archive: ${combined}`);
    }
    seenPaths.add(safeRel);
    const targetPath = path.resolve(destRoot, safeRel);
    if (targetPath !== destRoot && !targetPath.startsWith(destRoot + path.sep)) {
      throw new Error('Target path escapes destination directory.');
    }

    const size = parseOctal(header, 124, 12);
    offset += BLOCK_SIZE;
    const paddedSize = Math.ceil(size / BLOCK_SIZE) * BLOCK_SIZE;
    if (offset + paddedSize > tar.length) {
      throw new Error('Truncated tar archive.');
    }

    if (typeflag === '5') {
      await fs.mkdir(targetPath, { recursive: true, mode: 0o700 });
    } else {
      await fs.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });
      await fs.writeFile(targetPath, tar.subarray(offset, offset + size));
    }
    offset += paddedSize;
  }
}
