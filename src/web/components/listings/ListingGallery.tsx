import { useRef, useState, type ReactNode } from 'react';
import { ImageOff } from 'lucide-react';
import { FadeInImage } from '@web/components/ui';
import type { ListingPhotoDto } from '@web/lib/api';
import { LISTING_PHOTO_TRANSITION } from '@web/lib/view-transition';

function Slide({ photo, alt, isFirst }: { photo: ListingPhotoDto; alt: string; isFirst: boolean }) {
  return (
    <div className="relative size-full shrink-0 snap-center snap-always">
      {/* The small photo from the browse grid is usually cached: it fills the frame while the full one loads. */}
      <img src={photo.thumbUrl} alt="" aria-hidden="true" loading={isFirst ? undefined : 'lazy'} className="absolute inset-0 size-full object-contain outline-none" />
      <FadeInImage src={photo.displayUrl} alt={alt} loading={isFirst ? undefined : 'lazy'} className="relative size-full object-contain outline-none" />
    </div>
  );
}

function PhotoCounter({ index, total }: { index: number; total: number }) {
  return (
    <span aria-hidden="true" className="absolute end-3 bottom-3 rounded-full bg-surface/90 px-3 py-1 text-micro font-semibold text-ink backdrop-blur lg:hidden">
      <bdi dir="ltr" className="tabular-nums">{index + 1} / {total}</bdi>
    </span>
  );
}

/** Photos to swipe through (edge to edge on phones), with a thumbnail strip below. `actions` sit on the photo. */
export function ListingGallery({ photos, title, hasCatalogPhoto, leadingAction, actions }: {
  photos: ListingPhotoDto[];
  title: string;
  hasCatalogPhoto: boolean;
  leadingAction?: ReactNode;
  actions?: ReactNode;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  /** Scrolls to a photo; the scroll itself then marks it as the active one. */
  const showPhoto = (index: number) => {
    const track = trackRef.current;
    // In a right-to-left page the photos continue to the left, where the browser counts below zero.
    if (track) track.scrollLeft = -index * track.clientWidth;
  };

  return (
    <div className="space-y-3">
      <figure className="relative -mx-shell sm:-mx-cluster lg:mx-0">
        {/* Shares its transition name with the card photo, so opening a card glides the photo here. */}
        <div
          className="aspect-[4/5] w-full overflow-hidden bg-sunken max-lg:max-h-[68svh] lg:rounded-card"
          style={{ viewTransitionName: LISTING_PHOTO_TRANSITION }}
        >
          {photos.length > 0 ? (
            <div
              ref={trackRef}
              role="group"
              aria-label="صور القطعة"
              tabIndex={photos.length > 1 ? 0 : undefined}
              onScroll={(e) => setActiveIndex(Math.round(Math.abs(e.currentTarget.scrollLeft) / e.currentTarget.clientWidth))}
              className="flex size-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] motion-safe:scroll-smooth [&::-webkit-scrollbar]:hidden"
            >
              {photos.map((photo, index) => (
                <Slide key={photo.id} photo={photo} alt={index === 0 ? title : `${title}، الصورة ${index + 1}`} isFirst={index === 0} />
              ))}
            </div>
          ) : (
            <div className="flex h-full items-center justify-center text-ink-muted">
              <ImageOff className="size-8" aria-label="لا توجد صورة" />
            </div>
          )}
        </div>
        {leadingAction && <div className="absolute start-3 top-3 flex gap-2">{leadingAction}</div>}
        {actions && <div className="absolute end-3 top-3 flex gap-2">{actions}</div>}
        {photos.length > 1 && <PhotoCounter index={activeIndex} total={photos.length} />}
        {hasCatalogPhoto && (
          <figcaption className="absolute start-3 bottom-3 rounded-full bg-surface/90 px-3 py-1 text-micro font-medium text-ink backdrop-blur">
            صورة توضيحية من الكتالوج
          </figcaption>
        )}
      </figure>

      {photos.length > 1 && <GalleryThumbnails photos={photos} activeIndex={activeIndex} onSelect={showPhoto} />}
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
    <div className="flex gap-2 overflow-x-auto p-1 [scrollbar-width:none]">
      {photos.map((photo, index) => (
        <button
          key={photo.id}
          type="button"
          aria-label={`الصورة ${index + 1}`}
          aria-pressed={index === activeIndex}
          onClick={() => onSelect(index)}
          className={`aspect-[4/5] w-14 shrink-0 overflow-hidden rounded-control transition-opacity duration-150 ${
            index === activeIndex ? 'ring-2 ring-brand ring-offset-2 ring-offset-canvas' : 'opacity-70 hover:opacity-100'
          }`}
        >
          <img src={photo.thumbUrl} alt="" className="size-full object-cover" />
        </button>
      ))}
    </div>
  );
}
