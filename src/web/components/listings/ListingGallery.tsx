import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, ImageOff } from 'lucide-react';
import { PHOTO_BUTTON } from '@web/components/listings/photo-button';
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

/**
 * Previous and next arrows for a mouse. Phones swipe or use the small photos instead.
 * At the ends the arrows only look disabled, so keyboard focus is not lost there.
 */
function GalleryArrows({ index, total, onSelect }: { index: number; total: number; onSelect: (index: number) => void }) {
  const arrows = [
    { label: 'الصورة السابقة', target: index - 1, Icon: ChevronRight, side: 'start-3' },
    { label: 'الصورة التالية', target: index + 1, Icon: ChevronLeft, side: 'end-3' },
  ];
  return arrows.map(({ label, target, Icon, side }) => {
    const isEnd = target < 0 || target >= total;
    return (
      <div key={label} className={`absolute top-1/2 hidden -translate-y-1/2 lg:block ${side}`}>
        <button
          type="button"
          aria-label={label}
          aria-disabled={isEnd}
          onClick={() => { if (!isEnd) onSelect(target); }}
          className={`${PHOTO_BUTTON} aria-disabled:cursor-default aria-disabled:opacity-40`}
        >
          <Icon className="size-5" aria-hidden="true" />
        </button>
      </div>
    );
  });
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

  // Rapid presses should advance from the requested photo, even during a smooth scroll.
  const destination = useRef<number | null>(null);
  const startSwipe = () => { destination.current = null; };
  const showPhoto = (index: number) => {
    const track = trackRef.current;
    // In a right-to-left page the photos continue to the left, where the browser counts below zero.
    if (!track) return;
    destination.current = index;
    setActiveIndex(index);
    track.scrollLeft = -index * track.clientWidth;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const last = photos.length - 1;
    const targets: Partial<Record<string, number>> = { ArrowLeft: activeIndex + 1, ArrowRight: activeIndex - 1, Home: 0, End: last };
    const target = targets[event.key];
    if (target === undefined) return;
    event.preventDefault();
    showPhoto(Math.min(Math.max(target, 0), last));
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
              onKeyDown={onKeyDown}
              onPointerDown={startSwipe}
              onWheel={startSwipe}
              onScroll={({ currentTarget }) => {
                if (!currentTarget.clientWidth) return;
                const position = Math.round(-currentTarget.scrollLeft / currentTarget.clientWidth);
                const index = Math.max(0, Math.min(photos.length - 1, position));
                if (destination.current !== null && destination.current !== index) return;
                destination.current = null;
                setActiveIndex(index);
              }}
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
        {photos.length > 1 && (
          <>
            <PhotoCounter index={activeIndex} total={photos.length} />
            <GalleryArrows index={activeIndex} total={photos.length} onSelect={showPhoto} />
            <p aria-live="polite" className="sr-only">{`الصورة ${activeIndex + 1} من ${photos.length}`}</p>
          </>
        )}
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
  const stripRef = useRef<HTMLDivElement>(null);

  // Keeps the current small photo in view. It moves only the strip, never the page.
  useEffect(() => {
    const strip = stripRef.current;
    const active = strip?.children[activeIndex];
    if (!strip || !active) return;
    const stripBox = strip.getBoundingClientRect();
    const activeBox = active.getBoundingClientRect();
    strip.scrollLeft += activeBox.left + activeBox.width / 2 - (stripBox.left + stripBox.width / 2);
  }, [activeIndex]);

  return (
    <div ref={stripRef} className="flex gap-2 overflow-x-auto p-1 [scrollbar-width:none] motion-safe:scroll-smooth">
      {photos.map((photo, index) => (
        <button
          key={photo.id}
          type="button"
          aria-label={`الصورة ${index + 1}`}
          aria-pressed={index === activeIndex}
          onClick={() => onSelect(index)}
          className={`aspect-[4/5] w-14 shrink-0 overflow-hidden rounded-control transition-[opacity,scale] duration-150 ease-out-strong motion-safe:active:scale-95 ${
            index === activeIndex ? 'ring-2 ring-brand ring-offset-2 ring-offset-canvas' : 'opacity-70 hover:opacity-100'
          }`}
        >
          <img src={photo.thumbUrl} alt="" className="size-full object-cover" />
        </button>
      ))}
    </div>
  );
}
