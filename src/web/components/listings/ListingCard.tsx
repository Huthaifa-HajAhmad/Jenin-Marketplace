import { useRef, type MouseEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { HeartHandshake, ImageOff, Sparkles, Store } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { computeDiscountPct } from '@domain/pricing/fees';
import { CONDITION_META } from '@domain/listings/rules';
import { CardFavoriteButton } from '@web/components/listings/CardFavoriteButton';
import { Skeleton } from '@web/components/ui/shadcn/skeleton';
import { FadeInImage, Money } from '@web/components/ui';
import type { ListingItemDto } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';
import { LISTING_PHOTO_TRANSITION, runViewTransition } from '@web/lib/view-transition';

const PHOTO_FRAME =
  'relative aspect-[3/4] w-full overflow-hidden rounded-[12px] bg-sunken after:pointer-events-none after:absolute after:inset-0 after:rounded-[12px] after:ring-1 after:ring-inset after:ring-black/[0.06]';
// A white card with a hairline edge. The photo sits 6px inside, so 12px + 6px gives the 18px tile corner.
const CARD_FRAME = 'h-full rounded-tile bg-surface p-1.5 pb-3 shadow-card ring-1 ring-line';
// The card gives way under a finger on the product link, not on the heart.
const CARD_PRESS = 'motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out-strong motion-safe:has-[a:active]:scale-[0.98]';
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
    if (!runViewTransition(() => navigate(to), shared)) navigate(to, { state: 'product-entry' });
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

/** A shop keeps stock, so its last piece is news. A personal sale is a single piece by nature. */
function isLastShopPiece(item: ListingItemDto) {
  if (item.sellerChannel !== 'merchant' || !item.variants) return false;
  return item.variants.reduce((total, variant) => total + variant.availableStock, 0) === 1;
}

/** The words under the photo. The two-line title space keeps neighbouring cards level. */
function CardText({ item }: { item: ListingItemDto }) {
  return (
    <div className="flex flex-1 flex-col gap-tight px-1.5">
      <h2 className="line-clamp-2 min-h-12 text-subhead font-medium text-ink">{item.titleAr}</h2>
      <p className="line-clamp-1 text-caption text-ink-muted">
        <bdi dir="ltr" className="font-semibold text-ink">{item.sizeLabel}</bdi>
        {' · '}
        {CONDITION_META[item.condition]?.ar ?? item.condition}
      </p>
      {isLastShopPiece(item) && <p className="text-caption font-medium text-accent">بقيت قطعة واحدة</p>}
      {/* Pushed to the bottom, so prices line up across a row. */}
      <p className="mt-auto flex flex-wrap items-baseline gap-x-related">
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
  );
}

/** Match the first available size and price on the detail page without changing the cached listing. */
function cardOffer(item: ListingItemDto) {
  const size = item.variants?.find(variant => variant.availableStock > 0);
  if (!size) return item;
  const priceAgorot = size.variantPriceAgorot ?? item.priceAgorot;
  const regularPriceAgorot = item.regularPriceAgorot !== null && item.regularPriceAgorot > priceAgorot
    ? item.regularPriceAgorot : null;
  const discountPct = regularPriceAgorot === null ? null : computeDiscountPct(regularPriceAgorot, priceAgorot) || null;
  return { ...item, sizeLabel: size.sizeLabel, priceAgorot, regularPriceAgorot, discountPct };
}

/** One listing in the browse grid: the photo leads, then title, size and condition, then price. */
export function ListingCard({ item }: { item: ListingItemDto }) {
  const photo = item.photos[0];
  const offer = cardOffer(item);
  const { to, frameRef, onClick } = useOpenWithTransition(item);
  return (
    <div className={`${CARD_FRAME} ${CARD_PRESS}`}>
      {/* The heart is placed against this box, so it stays on the photo inside the frame. */}
      <div className="relative h-full">
        <Link to={to} onClick={onClick} className="group flex h-full flex-col gap-related text-inherit no-underline">
          <div ref={frameRef} className={PHOTO_FRAME}>
            {photo ? (
              <FadeInImage
                src={photo.thumbUrl}
                alt={item.titleAr}
                loading="lazy"
                fallback={<NoPhoto />}
                className="pointer-events-none size-full object-cover outline-none transition-[opacity,scale] duration-200 ease-out-strong motion-safe:group-hover:scale-[1.025]"
              />
            ) : (
              <NoPhoto />
            )}
            <PhotoChip item={offer} />
          </div>

          <CardText item={offer} />
        </Link>
        <CardFavoriteButton listingId={item.id} title={item.titleAr} />
      </div>
    </div>
  );
}

/** Placeholder with the same shape as a card, shown while the catalog loads. */
export function ListingCardSkeleton() {
  return (
    <div className={CARD_FRAME}>
      <div className="flex flex-col gap-related">
        <Skeleton className={PHOTO_FRAME} />
        <div className="flex flex-col gap-tight px-1.5">
          <div className="flex min-h-12 flex-col justify-center gap-related">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-2/3" />
          </div>
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-7 w-1/3" />
        </div>
      </div>
    </div>
  );
}
