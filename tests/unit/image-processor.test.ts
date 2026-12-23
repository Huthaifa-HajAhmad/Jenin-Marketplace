import type sharpType from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sharpSpy = vi.fn<(...args: Parameters<typeof sharpType>) => ReturnType<typeof sharpType>>();

vi.mock('sharp', async () => {
  const actual = await vi.importActual<{ default: typeof sharpType }>('sharp');
  sharpSpy.mockImplementation((...args) => actual.default(...args));
  const mocked = Object.assign(sharpSpy, actual.default);
  return { default: mocked };
});

const { ImageValidationError, processGarmentPhoto } = await import(
  '../../src/server/services/image-processor'
);
const { default: realSharp } = await vi.importActual<{ default: typeof sharpType }>('sharp');

const UNSUPPORTED_FORMAT_ERROR = 'صيغة الصورة غير مدعومة. الصيغ المدعومة: JPG, PNG, WebP.';

async function makeImage(
  format: 'jpeg' | 'png' | 'webp',
  withExif = false,
): Promise<Buffer> {
  const base = realSharp({
    create: {
      width: 64,
      height: 64,
      channels: 3,
      background: { r: 47, g: 93, b: 70 },
    },
  });
  if (format === 'jpeg') {
    const pipeline = base.jpeg({ quality: 90 });
    return (
      withExif
        ? pipeline.withExif({
            IFD0: { Make: 'JeninCam', Model: 'UnitTest' },
            IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '32/1 27/1 0/1' },
          })
        : pipeline
    ).toBuffer();
  }
  if (format === 'png') return base.png().toBuffer();
  return base.webp({ quality: 85 }).toBuffer();
}

describe('processGarmentPhoto signature validation', () => {
  beforeEach(() => {
    sharpSpy.mockClear();
  });

  it('refuses SVG uploads before calling sharp', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100"/></svg>',
      'utf8',
    );
    await expect(processGarmentPhoto(svg)).rejects.toMatchObject({
      name: ImageValidationError.name,
      message: UNSUPPORTED_FORMAT_ERROR,
    });
    expect(sharpSpy).not.toHaveBeenCalled();
  });

  it('refuses plain text uploads before calling sharp', async () => {
    const text = Buffer.from('not an image at all, just plain text payload', 'utf8');
    await expect(processGarmentPhoto(text)).rejects.toMatchObject({
      name: ImageValidationError.name,
      message: UNSUPPORTED_FORMAT_ERROR,
    });
    expect(sharpSpy).not.toHaveBeenCalled();
  });

  it('refuses truncated headers before calling sharp', async () => {
    const truncatedSamples = [
      Buffer.from([0xff, 0xd8]),
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      Buffer.from('RIFF\x00\x00\x00\x00', 'latin1'),
      Buffer.from('\x00\x00\x00\x18ftyp', 'latin1'),
      Buffer.from('\x00\x00\x00\x18ftypmp42', 'latin1'),
    ];
    for (const sample of truncatedSamples) {
      await expect(processGarmentPhoto(sample)).rejects.toMatchObject({
        name: ImageValidationError.name,
        message: UNSUPPORTED_FORMAT_ERROR,
      });
    }
    expect(sharpSpy).not.toHaveBeenCalled();
  });

  it('accepts valid JPEG, PNG and WebP and returns WebP output', async () => {
    for (const format of ['jpeg', 'png', 'webp'] as const) {
      const input = await makeImage(format);
      const result = await processGarmentPhoto(input);
      expect(result.contentType).toBe('image/webp');
      expect(result.width).toBe(64);
      expect(result.height).toBe(64);
      const meta = await realSharp(result.displayBuffer).metadata();
      expect(meta.format).toBe('webp');
    }
    expect(sharpSpy).toHaveBeenCalled();
  });

  it('strips EXIF and GPS metadata from uploaded JPEG images', async () => {
    const jpegWithGps = await makeImage('jpeg', true);
    const before = await realSharp(jpegWithGps).metadata();
    expect(before.exif).toBeDefined();
    expect(jpegWithGps.includes(Buffer.from('JeninCam'))).toBe(true);

    const result = await processGarmentPhoto(jpegWithGps);
    const displayMeta = await realSharp(result.displayBuffer).metadata();
    const thumbMeta = await realSharp(result.thumbBuffer).metadata();

    expect(displayMeta.exif).toBeUndefined();
    expect(displayMeta.iptc).toBeUndefined();
    expect(displayMeta.xmp).toBeUndefined();
    expect(thumbMeta.exif).toBeUndefined();
    expect(result.displayBuffer.includes(Buffer.from('JeninCam'))).toBe(false);
    expect(result.thumbBuffer.includes(Buffer.from('JeninCam'))).toBe(false);
  });
});
