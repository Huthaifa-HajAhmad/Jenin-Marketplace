import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { extractTarGzToDirectory, packDirectoryToTarGz } from '../../src/server/tar-gz';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function buildRawTarEntry(name: string, content: Buffer, typeflag = '0'): Buffer {
  const header = Buffer.alloc(512, 0);
  header.write(name, 0, 100, 'utf8');
  header.write('0000644\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(content.length.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
  header.write('00000000000\0', 136, 12, 'ascii');
  header.fill(0x20, 148, 156);
  header[156] = typeflag.charCodeAt(0);
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  let sum = 0;
  for (let i = 0; i < 512; i += 1) sum += header[i]!;
  header.write(sum.toString(8).padStart(6, '0'), 148, 6, 'ascii');
  header[154] = 0;
  header[155] = 0x20;
  const pad = content.length % 512 === 0 ? Buffer.alloc(0) : Buffer.alloc(512 - (content.length % 512), 0);
  return Buffer.concat([header, content, pad, Buffer.alloc(1024, 0)]);
}

describe('Zero-dependency POSIX ustar tar.gz helper', () => {
  it('round-trips UTF-8 text and binary files inside nested directories', async () => {
    const src = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-tar-src-'));
    const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-tar-dst-'));
    dirs.push(src, dst);

    fs.mkdirSync(path.join(src, 'uploads'), { recursive: true });
    fs.writeFileSync(path.join(src, 'manifest.json'), JSON.stringify({ note: 'سوق جنين' }), 'utf8');
    const binary = Buffer.from([0x00, 0x52, 0x49, 0x46, 0x46, 0xff, 0xfe, 0x10]);
    fs.writeFileSync(path.join(src, 'uploads', 'photo.webp'), binary);

    const archive = await packDirectoryToTarGz(src);
    expect(archive[0]).toBe(0x1f);
    expect(archive[1]).toBe(0x8b);

    await extractTarGzToDirectory(archive, dst);
    expect(JSON.parse(fs.readFileSync(path.join(dst, 'manifest.json'), 'utf8'))).toEqual({ note: 'سوق جنين' });
    expect(fs.readFileSync(path.join(dst, 'uploads', 'photo.webp')).equals(binary)).toBe(true);
  });

  it('rejects path traversal, absolute paths, and symlink entries', async () => {
    const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-tar-bad-'));
    dirs.push(dst);

    await expect(
      extractTarGzToDirectory(gzipSync(buildRawTarEntry('../evil.txt', Buffer.from('x'))), dst),
    ).rejects.toThrow();

    await expect(
      extractTarGzToDirectory(gzipSync(buildRawTarEntry('/etc/passwd', Buffer.from('x'))), dst),
    ).rejects.toThrow();

    await expect(
      extractTarGzToDirectory(gzipSync(buildRawTarEntry('link', Buffer.alloc(0), '2')), dst),
    ).rejects.toThrow();
  });

  it('supports long paths via ustar prefix and rejects bad checksums, truncation, and duplicates', async () => {
    const src = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-tar-long-src-'));
    const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-tar-long-dst-'));
    dirs.push(src, dst);

    const deepDir = path.join(src, 'a'.repeat(40), 'b'.repeat(40), 'c'.repeat(30));
    fs.mkdirSync(deepDir, { recursive: true });
    fs.writeFileSync(path.join(deepDir, 'photo.webp'), Buffer.from('ok'));
    const longArchive = await packDirectoryToTarGz(src);
    await extractTarGzToDirectory(longArchive, dst);
    expect(
      fs.readFileSync(path.join(dst, 'a'.repeat(40), 'b'.repeat(40), 'c'.repeat(30), 'photo.webp'), 'utf8'),
    ).toBe('ok');

    // Bad checksum
    const badTar = buildRawTarEntry('file.txt', Buffer.from('abc'));
    badTar[0] = 'z'.charCodeAt(0);
    await expect(extractTarGzToDirectory(gzipSync(badTar), dst)).rejects.toThrow(/checksum/i);

    // Truncated archive
    const truncated = buildRawTarEntry('file.txt', Buffer.from('hello world')).subarray(0, 513);
    await expect(extractTarGzToDirectory(gzipSync(truncated), dst)).rejects.toThrow(/truncated/i);

    // Duplicate entry
    const one = buildRawTarEntry('dup.txt', Buffer.from('1')).subarray(0, 1024);
    const dup = Buffer.concat([one, one, Buffer.alloc(1024, 0)]);
    await expect(extractTarGzToDirectory(gzipSync(dup), dst)).rejects.toThrow(/duplicate/i);
  });
});
