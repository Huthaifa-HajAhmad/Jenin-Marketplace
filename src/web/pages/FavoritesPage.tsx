import { useQuery } from '@tanstack/react-query';
import { Heart, ImageOff, TrendingDown } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { CardFavoriteButton } from '@web/components/listings/CardFavoriteButton';
import { ListingCardSkeleton } from '@web/components/listings/ListingCard';
import { SavedSearchesSection } from '@web/components/notifications/SavedSearchesSection';
import { Button, buttonClass, Card, FadeInImage, Money, PageTitle } from '@web/components/ui';
import { PageLoading } from '@web/components/ui/PageLoading';
import { fetchFavorites, type FavoriteItemDto } from '@web/lib/notification-api';
import { queryKeys } from '@web/lib/query-keys';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';
import { useAccount } from '@web/lib/use-account';

function NoPhoto() {
  return <ImageOff className="m-auto size-6 text-ink-muted" aria-hidden="true" />;
}

/** A saved item, shaped like a card in the browse grid. A lower price than when it was saved is marked. */
function FavoriteCard({ item }: { item: FavoriteItemDto }) {
  return (
    <li className="relative rounded-tile bg-surface p-1.5 pb-3 shadow-card ring-1 ring-line motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out-strong motion-safe:has-[a:active]:scale-[0.98]">
      <div className="relative h-full">
        <Link to={`/items/${item.listingId}`} state="product-entry" className="flex h-full flex-col gap-related text-inherit no-underline">
          <div className="relative flex aspect-[3/4] w-full overflow-hidden rounded-[12px] bg-sunken after:pointer-events-none after:absolute after:inset-0 after:rounded-[12px] after:ring-1 after:ring-inset after:ring-black/[0.06]">
            {item.thumbUrl ? (
              <FadeInImage src={item.thumbUrl} alt="" loading="lazy" fallback={<NoPhoto />} className="size-full object-cover outline-none" />
            ) : (
              <NoPhoto />
            )}
            {item.hasPriceDrop && (
              <span className="absolute start-2 bottom-2 inline-flex h-7 items-center gap-1 rounded-full bg-accent px-2.5 text-micro font-semibold text-white">
                <TrendingDown className="size-3.5" aria-hidden="true" />
                <span>انخفض <bdi dir="ltr" className="tabular-nums">{item.priceDropPct}%</bdi></span>
              </span>
            )}
          </div>
          <div className="flex flex-1 flex-col gap-tight px-1.5">
            <h2 className="line-clamp-2 min-h-12 text-subhead font-medium text-ink">{item.titleAr}</h2>
            <p className="line-clamp-1 text-caption text-ink-muted">
              <bdi dir="ltr" className="font-semibold text-ink">{item.sizeLabel}</bdi> · {item.area}
            </p>
            <p className="mt-auto flex flex-wrap items-baseline gap-x-related">
              <span className="text-heading font-bold text-ink"><Money agorot={item.currentPriceAgorot} /></span>
              {item.hasPriceDrop && (
                <span className="text-caption text-ink-muted line-through"><Money agorot={item.lastSeenPriceAgorot} /></span>
              )}
            </p>
          </div>
        </Link>
        <CardFavoriteButton listingId={item.listingId} title={item.titleAr} />
      </div>
    </li>
  );
}

/** A framed next step. It has no icon of its own: the page title already shows the heart. */
function FavoritesPrompt({ title, to, action }: { title: string; to: string; action: string }) {
  return (
    <Card className="flex flex-wrap items-center justify-between gap-group">
      <h2 className="text-heading font-semibold text-ink">{title}</h2>
      <Link to={to} className={buttonClass({ size: 'sm' })}>{action}</Link>
    </Card>
  );
}

function FavoritesGrid({ userId }: { userId: string }) {
  const favorites = useQuery({ queryKey: queryKeys.favorites(userId), queryFn: fetchFavorites });
  if (favorites.isError) {
    return (
      <Card className="space-y-3">
        <ErrorBanner message={favorites.error.message} />
        <Button variant="secondary" onClick={() => void favorites.refetch()}>إعادة المحاولة</Button>
      </Card>
    );
  }
  if (favorites.data?.items.length === 0) {
    return <FavoritesPrompt title="لا توجد قطع محفوظة" to="/" action="تصفّح القطع" />;
  }
  return (
    <ul className="grid list-none grid-cols-2 gap-x-related gap-y-group p-0 sm:grid-cols-3 sm:gap-cluster">
      {favorites.data
        ? favorites.data.items.map((item) => <FavoriteCard key={item.listingId} item={item} />)
        : Array.from({ length: 4 }, (_, index) => <li key={index}><ListingCardSkeleton /></li>)}
    </ul>
  );
}

/** Items the buyer saved with the heart, and the searches they want to hear about. */
export function FavoritesPage() {
  const { me, user, verified } = useAccount();
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get('q')?.trim() ?? '';
  const initialCategory = searchParams.get('category')?.trim() ?? '';
  const initialArea = searchParams.get('area')?.trim() ?? '';
  const initialMaxPrice = searchParams.get('maxPrice')?.trim() ?? '';
  const hasSavedPrefill = Boolean(initialQuery || initialCategory || initialArea || initialMaxPrice);
  const prefill = { query: initialQuery, category: initialCategory, area: initialArea, maxPrice: initialMaxPrice };
  if (me.isLoading) return <PageLoading />;
  return (
    <div className="space-y-section">
      <PageTitle icon={Heart}>المفضلة</PageTitle>
      {/* "حفظ البحث" on the browse page leads here with the active filters, so that form comes first then. */}
      {user && verified ? (
        <>
          {hasSavedPrefill && <SavedSearchesSection userId={user.id} initialQuery={initialQuery} initialFilters={prefill} />}
          <FavoritesGrid userId={user.id} />
          {!hasSavedPrefill && <SavedSearchesSection userId={user.id} initialQuery="" />}
        </>
      ) : (
        <FavoritesPrompt title="سجّل الدخول لحفظ القطع" to={SIGN_IN_AND_RETURN} action="سجّل الدخول للمتابعة" />
      )}
    </div>
  );
}
