import { useState } from 'react';
import { uploadGarmentPhoto } from '@web/lib/api';
import { resizeImageBeforeUpload } from '@web/lib/image-upload';

export interface UploadedPhoto {
  photoId: string;
  thumbUrl: string;
}

export const MAX_PHOTOS = 8;

type PhotoUpdate = (update: (prev: UploadedPhoto[]) => UploadedPhoto[]) => void;

/**
 * Uploads picked or dropped images one by one, after shrinking each in the
 * browser (longest side 1600px), and moves photos earlier or later in the list.
 */
export function usePhotoUploads(photos: UploadedPhoto[], onChange: PhotoUpdate) {
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remaining = MAX_PHOTOS - photos.length;

  const addFiles = async (files: File[]) => {
    const images = files.filter((file) => file.type.startsWith('image/'));
    const accepted = images.slice(0, Math.max(0, remaining));
    if (accepted.length === 0) return;
    setError(images.length > remaining ? `يمكن إضافة ${MAX_PHOTOS} صور كحد أقصى.` : null);
    setIsUploading(true);
    for (const file of accepted) {
      await resizeImageBeforeUpload(file, 1600, 0.85)
        .then(uploadGarmentPhoto)
        .then(
          (uploaded) => onChange((prev) => [...prev, { photoId: uploaded.photoId, thumbUrl: uploaded.thumbUrl }].slice(0, MAX_PHOTOS)),
          (err: Error) => setError(err.message),
        );
    }
    setIsUploading(false);
  };

  const move = (index: number, step: -1 | 1) =>
    onChange((prev) => {
      const target = index + step;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      if (moved) next.splice(target, 0, moved);
      return next;
    });

  return { isUploading, error, remaining, addFiles, move };
}
