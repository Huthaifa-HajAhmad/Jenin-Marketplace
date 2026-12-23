import sharp, { type Metadata, type SharpOptions } from 'sharp';

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const ALLOWED_INPUT_FORMATS = new Set(['jpeg', 'png', 'webp', 'avif', 'heif']);
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ISO_BMFF_IMAGE_BRANDS = new Set([
  'avif',
  'avis',
  'avio',
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'hevm',
  'hevs',
  'mif1',
  'msf1',
]);

function isIsoBmffImage(buffer: Buffer): boolean {
  return (
    buffer.toString('ascii', 4, 8) === 'ftyp' &&
    ISO_BMFF_IMAGE_BRANDS.has(buffer.toString('ascii', 8, 12))
  );
}

/**
 * Checks leading file signature bytes so non-image payloads (such as SVG or text)
 * never reach the native image parser.
 */
function hasAllowedImageSignature(buffer: Buffer): boolean {
  if (buffer.byteLength < 12) return false;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true;
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return true;
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return true;
  }
  return isIsoBmffImage(buffer);
}

export interface ProcessedGarmentImage {
  displayBuffer: Buffer;
  thumbBuffer: Buffer;
  width: number;
  height: number;
  contentType: 'image/webp';
}

export class ImageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageValidationError';
  }
}

/**
 * Validates, auto-orients, converts to WebP, and strips EXIF/GPS/IPTC/XMP metadata.
 */
export async function processGarmentPhoto(inputBuffer: Buffer): Promise<ProcessedGarmentImage> {
  if (!inputBuffer || inputBuffer.byteLength === 0) {
    throw new ImageValidationError('ملف الصورة فارغ.');
  }
  if (inputBuffer.byteLength > MAX_UPLOAD_BYTES) {
    throw new ImageValidationError('حجم الصورة يتجاوز الحد الأقصى المسموح (8 ميجابايت).');
  }
  if (!hasAllowedImageSignature(inputBuffer)) {
    throw new ImageValidationError('صيغة الصورة غير مدعومة. الصيغ المدعومة: JPG, PNG, WebP.');
  }

  const sharpOptions: SharpOptions = { failOn: 'error', limitInputPixels: 40_000_000 };
  let metadata: Metadata;
  try {
    metadata = await sharp(inputBuffer, sharpOptions).metadata();
  } catch {
    throw new ImageValidationError('تعذّر قراءة الصورة. يرجى رفع ملف JPG أو PNG أو WebP صالح.');
  }

  if (!metadata.format || !ALLOWED_INPUT_FORMATS.has(metadata.format)) {
    throw new ImageValidationError('صيغة الصورة غير مدعومة. الصيغ المدعومة: JPG, PNG, WebP.');
  }

  if (!metadata.width || !metadata.height || metadata.width < 16 || metadata.height < 16) {
    throw new ImageValidationError('أبعاد الصورة صغيرة جداً.');
  }
  if (metadata.width > 8000 || metadata.height > 8000) {
    throw new ImageValidationError('أبعاد الصورة كبيرة جداً. يرجى رفع صورة أصغر.');
  }

  // Sharp drops EXIF, XMP, ICC, and IPTC metadata by default unless keepMetadata/withMetadata is called.
  const displayResult = await sharp(inputBuffer, sharpOptions)
    .rotate()
    .resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer({ resolveWithObject: true });

  const thumbBuffer = await sharp(displayResult.data)
    .resize({ width: 420, height: 420, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 76 })
    .toBuffer();

  return {
    displayBuffer: displayResult.data,
    thumbBuffer,
    width: displayResult.info.width,
    height: displayResult.info.height,
    contentType: 'image/webp',
  };
}
