import sharp from 'sharp';

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const ALLOWED_INPUT_FORMATS = new Set(['jpeg', 'png', 'webp', 'avif', 'heif']);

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

  const sharpOptions: sharp.SharpOptions = { failOn: 'error', limitInputPixels: 40_000_000 };
  let metadata: sharp.Metadata;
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
