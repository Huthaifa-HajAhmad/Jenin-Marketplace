/**
 * Draws the photo at most maxDimension pixels on its longest side. JPEG has no
 * transparency, so other formats get a white background first.
 */
function drawScaled(bitmap: ImageBitmap, maxDimension: number, fillWhite: boolean): HTMLCanvasElement | null {
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) return null;
  if (fillWhite) {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** "beach.png" becomes "beach.jpg"; a name that is only an extension becomes "photo.jpg". */
function jpegFileName(name: string): string {
  return `${name.replace(/\.[^.]+$/, '') || 'photo'}.jpg`;
}

/** Old browsers, server-side rendering and non-image files are uploaded unchanged. */
function canResizeInBrowser(file: File): boolean {
  return typeof createImageBitmap === 'function' && typeof document !== 'undefined' && file.type.startsWith('image/');
}

/**
 * Shrinks a phone photo in the browser before upload, so sellers on slow
 * mobile data send about 300 KB instead of a 5 MB camera original.
 * The server still strips location metadata (EXIF/GPS) from every upload.
 */
export async function resizeImageBeforeUpload(file: File, maxDimension = 1600, quality = 0.85): Promise<File> {
  if (!canResizeInBrowser(file)) return file;

  // imageOrientation 'from-image' applies the camera rotation so portraits stay upright.
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!bitmap) return file;

  const largestSide = Math.max(bitmap.width, bitmap.height);
  const alreadySmallAndCompressed = largestSide <= maxDimension && /^image\/(jpeg|webp)$/.test(file.type);
  if (alreadySmallAndCompressed) {
    bitmap.close();
    return file;
  }

  const canvas = drawScaled(bitmap, maxDimension, file.type !== 'image/jpeg');
  bitmap.close();
  if (!canvas) return file;

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob || blob.size >= file.size) return file;

  return new File([blob], jpegFileName(file.name), { type: 'image/jpeg', lastModified: file.lastModified });
}
