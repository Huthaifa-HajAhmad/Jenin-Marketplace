import { useState } from 'react';
import { ImageOff } from 'lucide-react';
import { FadeInImage } from '@web/components/ui';
import type { ListingPhotoDto } from '@web/lib/api';
import { LISTING_PHOTO_TRANSITION } from '@web/lib/view-transition';

/** The main photo (edge to edge on phones) with a thumbnail strip below. */
export function ListingGallery({
  photos,
  title,
  hasCatalogPhoto,
}: {
  photos: ListingPhotoDto[];
  title: string;
  hasCatalogPhoto: boolean;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const activePhoto = photos[activeIndex] ?? photos[0];

  return (
    <div className="space-y-3">
      <figure className="relative m-0 overflow-hidden rounded-card bg-sunken max-lg:-mx-4 max-lg:rounded-none">
        {/* Shares its transition name with the card photo, so opening a card glides the photo here. */}
        <div className="relative aspect-[4/5] w-full max-lg:max-h-[68svh]" style={{ viewTransitionName: LISTING_PHOTO_TRANSITION }}>
          {activePhoto ? (
            <>
              {/* The small photo from the browse grid is usually cached: it fills the frame while the full one loads. */}
              <img src={activePhoto.thumbUrl} alt="" aria-hidden="true" className="absolute inset-0 size-full object-contain outline-none" />
              <FadeInImage key={activePhoto.id} src={activePhoto.displayUrl} alt={title} className="relative size-full object-contain outline-none" />
            </>
          ) : (
            <div className="flex h-full items-center justify-center text-ink-muted">
              <ImageOff className="size-8" aria-label="لا توجد صورة" />
            </div>
          )}
        </div>
        {hasCatalogPhoto && (
          <figcaption className="absolute bottom-3 start-3 rounded-full bg-surface/90 px-3 py-1 text-micro font-medium text-ink backdrop-blur">
            صورة توضيحية من الكتالوج
          </figcaption>
        )}
      </figure>

      {photos.length > 1 && <GalleryThumbnails photos={photos} activeIndex={activeIndex} onSelect={setActiveIndex} />}
    </div>
  );
}

function GalleryThumbnails({
  photos,
  activeIndex,
  onSelect,
}: {
  photos: ListingPhotoDto[];
  activeIndex: number;
  onSelect: (index: number) => void;
}) {
  return (
    <div className="flex gap-2 overflow-x-auto p-1">
      {photos.map((photo, index) => (
        <button
          key={photo.id}
          type="button"
          aria-label={`الصورة ${index + 1}`}
          aria-pressed={index === activeIndex}
          onClick={() => onSelect(index)}
          className={`aspect-[4/5] w-14 shrink-0 overflow-hidden rounded-control transition-opacity duration-150 ${
            index === activeIndex ? 'ring-2 ring-ink ring-offset-2 ring-offset-canvas' : 'opacity-70 hover:opacity-100'
          }`}
        >
          <img src={photo.thumbUrl} alt="" className="size-full object-cover" />
        </button>
      ))}
    </div>
  );
}
