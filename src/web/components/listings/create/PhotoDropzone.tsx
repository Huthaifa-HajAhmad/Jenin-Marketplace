import type { DragEvent } from 'react';
import { ArrowLeft, ArrowRight, Camera, X } from 'lucide-react';
import { Notice } from '@web/components/listings/Notice';
import { MAX_PHOTOS, usePhotoUploads, type UploadedPhoto } from '@web/components/listings/create/use-photo-uploads';

export { MAX_PHOTOS, type UploadedPhoto };
export const PHOTO_HINT_ID = 'listing-photos-hint';

const ICON_BUTTON =
  'flex size-8 items-center justify-center rounded-full bg-surface/90 text-ink shadow-segment disabled:opacity-40';

function PhotoPicker({ disabled, isUploading, onFiles }: { disabled: boolean; isUploading: boolean; onFiles: (files: File[]) => void }) {
  return (
    <label
      className={`inline-flex h-11 cursor-pointer items-center gap-2 rounded-control bg-surface px-5 text-subhead font-semibold text-ink ring-1 ring-inset ring-line-strong hover:bg-sunken ${
        disabled ? 'pointer-events-none bg-sunken text-ink-muted' : ''
      }`}
    >
      {isUploading ? 'جاري رفع الصور...' : 'اختيار صور'}
      <input
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        disabled={disabled}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          onFiles(files);
        }}
        className="sr-only"
      />
    </label>
  );
}

function PhotoThumb({ photo, index, isLast, onRemove, onMove }: {
  photo: UploadedPhoto;
  index: number;
  isLast: boolean;
  onRemove: () => void;
  onMove: (step: -1 | 1) => void;
}) {
  return (
    <li className="relative aspect-square overflow-hidden rounded-tile">
      <img
        src={photo.thumbUrl}
        alt={`صورة القطعة ${index + 1}`}
        className="size-full object-cover outline outline-1 -outline-offset-1 outline-black/10"
      />
      <button type="button" aria-label={`حذف صورة القطعة ${index + 1}`} onClick={onRemove} className={`absolute end-1 top-1 ${ICON_BUTTON}`}>
        <X className="size-4" aria-hidden="true" />
      </button>
      <div className="absolute inset-x-1 bottom-1 flex justify-between">
        <button type="button" aria-label={`تقديم صورة القطعة ${index + 1}`} disabled={index === 0} onClick={() => onMove(-1)} className={ICON_BUTTON}>
          <ArrowRight className="size-4 ltr:rotate-180" aria-hidden="true" />
        </button>
        <button type="button" aria-label={`تأخير صورة القطعة ${index + 1}`} disabled={isLast} onClick={() => onMove(1)} className={ICON_BUTTON}>
          <ArrowLeft className="size-4 ltr:rotate-180" aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

/**
 * Drop or pick up to 8 photos. Each one is shrunk in the browser first
 * (longest side 1600px), then uploaded one by one; the first photo is the cover.
 */
export function PhotoDropzone({
  photos,
  onChange,
}: {
  photos: UploadedPhoto[];
  onChange: (update: (prev: UploadedPhoto[]) => UploadedPhoto[]) => void;
}) {
  const { isUploading, error, remaining, addFiles, move } = usePhotoUploads(photos, onChange);

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (isUploading || remaining <= 0) return;
    void addFiles(Array.from(event.dataTransfer.files));
  };

  return (
    <div
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleDrop}
      className="space-y-4 rounded-[22px] border-2 border-dashed border-line-strong p-6"
    >
      <div className="flex flex-col items-center gap-3 text-center">
        <Camera className="size-8 text-brand" aria-hidden="true" />
        <p id={PHOTO_HINT_ID} className="m-0 text-subhead font-medium text-ink">
          اسحب الصور هنا أو اخترها · <bdi dir="ltr" className="tabular-nums">{photos.length}/{MAX_PHOTOS}</bdi>
        </p>
        <PhotoPicker disabled={remaining <= 0 || isUploading} isUploading={isUploading} onFiles={(files) => void addFiles(files)} />
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      {photos.length > 0 && (
        <ol className="m-0 grid list-none grid-cols-3 gap-3 p-0 sm:grid-cols-4">
          {photos.map((photo, index) => (
            <PhotoThumb
              key={photo.photoId}
              photo={photo}
              index={index}
              isLast={index === photos.length - 1}
              onRemove={() => onChange((prev) => prev.filter((p) => p.photoId !== photo.photoId))}
              onMove={(step) => move(index, step)}
            />
          ))}
        </ol>
      )}
    </div>
  );
}
