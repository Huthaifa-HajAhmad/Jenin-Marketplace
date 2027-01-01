import { useRef, type MouseEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { HeartHandshake, ImageOff, Sparkles, Store } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { CONDITION_META } from '@domain/listings/rules';
import { CardFavoriteButton } from '@web/components/listings/CardFavoriteButton';
import { Skeleton } from '@web/components/ui/shadcn/skeleton';
import { FadeInImage, Money } from '@web/components/ui';
import type { ListingItemDto } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';
import { LISTING_PHOTO_TRANSITION, runViewTransition } from '@web/lib/view-transition';

const PHOTO_FRAME =
  'relative aspect-[3/4] w-full overflow-hidden rounded-tile bg-sunken after:pointer-events-none after:absolute after:inset-0 after:rounded-tile after:ring-1 after:ring-inset after:ring-black/[0.06]';
const CHIP = 'absolute bottom-2 inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-micro font-semibold';

/**
 * The one label a photo carries: the discount for shop deals, otherwise how the item is sold.
 * Personal sales are the default and carry none. It sits at the bottom so it never meets the heart.
 */
function PhotoChip({ item }: { item: ListingItemDto }) {
  if (item.discountPct !== null) {
    return (
      <span data-slot="photo-chip" className={`${CHIP} start-2 bg-accent text-white`}>
        <Store className="size-3.5" aria-hidden="true" />
        <span className="sr-only">عرض محل، </span>
        خصم <bdi dir="ltr" className="tabular-nums">{item.discountPct}%</bdi>
      </span>
    );
  }
  if (item.listingType === 'donation') {
    return (
      <span data-slot="photo-chip" className={`${CHIP} start-2 bg-surface/90 text-donation backdrop-blur`}>
        <HeartHandshake className="size-3.5" aria-hidden="true" />
        للتبرع
      </span>
    );
  }
  if (item.sellerChannel === 'merchant') {
    return (
      <span data-slot="photo-chip" className={`${CHIP} start-2 bg-surface/90 text-accent backdrop-blur`}>
        <Store className="size-3.5" aria-hidden="true" />
        عرض محل
      </span>
    );
  }
  if (item.serviceMode === 'managed') {
    return (
      <span data-slot="photo-chip" className={`${CHIP} start-2 bg-surface/90 text-brand backdrop-blur`}>
        <Sparkles className="size-3.5" aria-hidden="true" />
        خلّيها علينا
      </span>
    );
  }
  return null;
}

/**
 * Opening a card glides its photo into the product page. The card already holds the
 * item's data, so the product page can draw at once while it refreshes in the background.
 */
function useOpenWithTransition(item: ListingItemDto) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const frameRef = useRef<HTMLDivElement>(null);
  const to = `/items/${item.id}`;

  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    // Let the browser handle new tabs, new windows and other modified clicks.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    // Marked as old (updatedAt 0), so every page showing it still fetches the latest copy.
    if (!client.getQueryData(queryKeys.listing(item.id))) client.setQueryData(queryKeys.listing(item.id), { listing: item }, { updatedAt: 0 });
    const shared = { element: frameRef.current, name: LISTING_PHOTO_TRANSITION };
    if (!runViewTransition(() => navigate(to), shared)) navigate(to);
  };
  return { to, frameRef, onClick };
}

function NoPhoto() {
  return (
    <div className="flex h-full items-center justify-center text-ink-muted">
      <ImageOff className="size-6" aria-label="لا توجد صورة" />
    </div>
  );
}

/** One listing in the browse grid: the photo leads, then title, size and condition, then price. */
export function ListingCard({ item }: { item: ListingItemDto }) {
  const photo = item.photos[0];
  const { to, frameRef, onClick } = useOpenWithTransition(item);
  return (
    <div className="relative">
      <Link to={to} onClick={onClick} className="group flex flex-col gap-related text-inherit no-underline">
        <div ref={frameRef} className={PHOTO_FRAME}>
          {photo ? (
            <FadeInImage
              src={photo.thumbUrl}
              alt={item.titleAr}
              loading="lazy"
              fallback={<NoPhoto />}
              className="pointer-events-none size-full object-cover outline-none transition-[opacity,transform] duration-500 ease-out-strong group-hover:scale-[1.03]"
            />
          ) : (
            <NoPhoto />
          )}
          <PhotoChip item={item} />
        </div>

        <div className="flex flex-col gap-tight px-0.5">
          <h2 className="line-clamp-1 text-subhead font-medium text-ink">{item.titleAr}</h2>
          <p className="line-clamp-1 text-caption text-ink-muted">
            <bdi dir="ltr" className="font-semibold text-ink">{item.sizeLabel}</bdi>
            {' · '}
            {CONDITION_META[item.condition]?.ar ?? item.condition}
          </p>
          <p className="flex items-baseline gap-related">
            <span className={`text-heading font-bold ${item.discountPct === null ? 'text-ink' : 'text-accent'}`}>
              <Money agorot={item.priceAgorot} />
            </span>
            {item.regularPriceAgorot !== null && (
              <span className="text-caption text-ink-muted line-through">
                <Money agorot={item.regularPriceAgorot} />
              </span>
            )}
          </p>
        </div>
      </Link>
      <CardFavoriteButton listingId={item.id} title={item.titleAr} />
    </div>
  );
}

/** Placeholder with the same shape as a card, shown while the catalog loads. */
export function ListingCardSkeleton() {
  return (
    <div className="flex flex-col gap-2.5">
      <Skeleton className={PHOTO_FRAME} />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-3.5 w-1/2" />
      <Skeleton className="mt-1 h-5 w-1/3" />
    </div>
  );
}
