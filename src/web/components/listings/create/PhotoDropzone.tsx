import type { DragEvent } from 'react';
import { ArrowDown, ArrowUp, Camera, Trash2 } from 'lucide-react';
import { Notice } from '@web/components/listings/Notice';
import { MAX_PHOTOS, usePhotoUploads, type UploadedPhoto } from '@web/components/listings/create/use-photo-uploads';

export { MAX_PHOTOS, type UploadedPhoto };
const PHOTO_HINT_ID = 'listing-photos-hint';
const PHOTO_ERROR_ID = 'listing-photos-error';

const ICON_BUTTON = 'flex size-11 shrink-0 items-center justify-center rounded-full text-ink hover:bg-sunken disabled:opacity-40';

function PhotoPicker({ disabled, isUploading, hasError, onFiles }: { disabled: boolean; isUploading: boolean; hasError: boolean; onFiles: (files: File[]) => void }) {
  return (
    <label
      className={`inline-flex h-11 cursor-pointer items-center gap-2 rounded-control bg-surface px-5 text-subhead font-semibold text-ink ring-1 ring-inset ring-line-strong hover:bg-sunken has-focus-visible:ring-2 has-focus-visible:ring-brand ${
        disabled ? 'pointer-events-none bg-sunken text-ink-muted' : ''
      }`}
    >
      {isUploading ? 'جاري رفع الصور...' : 'اختيار صور'}
      <input
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        disabled={disabled}
        aria-invalid={hasError ? true : undefined}
        aria-describedby={hasError ? `${PHOTO_ERROR_ID} ${PHOTO_HINT_ID}` : PHOTO_HINT_ID}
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

/** One photo per row: the picture, its place, and its buttons beside it so they never cover the picture. */
function PhotoRow({ photo, index, isLast, onRemove, onMove }: {
  photo: UploadedPhoto;
  index: number;
  isLast: boolean;
  onRemove: () => void;
  onMove: (step: -1 | 1) => void;
}) {
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-tile p-1 ring-1 ring-inset ring-line">
      <img src={photo.thumbUrl} alt={`صورة القطعة ${index + 1}`} className="size-16 shrink-0 rounded-control object-cover" />
      <span className="flex-1 text-caption font-medium text-ink">{index === 0 ? 'الغلاف' : <bdi dir="ltr">{index + 1}</bdi>}</span>
      <span className="flex">
        <button type="button" aria-label={`تقديم صورة القطعة ${index + 1}`} disabled={index === 0} onClick={() => onMove(-1)} className={ICON_BUTTON}>
          <ArrowUp className="size-4" aria-hidden="true" />
        </button>
        <button type="button" aria-label={`تأخير صورة القطعة ${index + 1}`} disabled={isLast} onClick={() => onMove(1)} className={ICON_BUTTON}>
          <ArrowDown className="size-4" aria-hidden="true" />
        </button>
        <button type="button" aria-label={`حذف صورة القطعة ${index + 1}`} onClick={onRemove} className={`${ICON_BUTTON} text-danger`}>
          <Trash2 className="size-4" aria-hidden="true" />
        </button>
      </span>
    </li>
  );
}

/**
 * Drop or pick up to 8 photos. Each one is shrunk in the browser first
 * (longest side 1600px), then uploaded one by one; the first photo is the cover.
 */
export function PhotoDropzone({
  photos,
  error: missingPhoto,
  onChange,
  optional = false,
}: {
  photos: UploadedPhoto[];
  error?: string;
  onChange: (update: (prev: UploadedPhoto[]) => UploadedPhoto[]) => void;
  optional?: boolean;
}) {
  const { isUploading, error, remaining, addFiles, move } = usePhotoUploads(photos, onChange);

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (isUploading || remaining <= 0) return;
    void addFiles(Array.from(event.dataTransfer.files));
  };

  return (
    <div onDragOver={(event) => event.preventDefault()} onDrop={handleDrop} className="space-y-group">
      <div className={`flex flex-col items-center gap-group rounded-[22px] border-2 border-dashed p-tile-pad text-center sm:p-card-pad ${missingPhoto ? 'border-danger' : 'border-line-strong'}`}>
        <Camera className="size-8 text-brand" aria-hidden="true" />
        <p id={PHOTO_HINT_ID} className={`${optional ? '' : 'required-mark '}text-subhead font-medium text-ink`}>
          <span className="pointer-coarse:hidden">اسحب الصور هنا أو اخترها</span>
          <span className="pointer-fine:hidden">أضف صور القطعة</span> · <bdi dir="ltr" className="tabular-nums">{photos.length}/{MAX_PHOTOS}</bdi>
        </p>
        {optional && (
          <p className="text-caption text-ink-muted">اختياري مع «خلّيها علينا» — يصوّر فريقنا القطعة ويقيسها في المحل عند الاستلام.</p>
        )}
        <PhotoPicker disabled={remaining <= 0 || isUploading} isUploading={isUploading} hasError={Boolean(missingPhoto)} onFiles={(files) => void addFiles(files)} />
      </div>
      {missingPhoto && <p id={PHOTO_ERROR_ID} className="text-caption font-medium text-danger">{missingPhoto}</p>}

      {error && <Notice tone="error">{error}</Notice>}

      {photos.length > 0 && (
        <ol className="grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2">
          {photos.map((photo, index) => (
            <PhotoRow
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
