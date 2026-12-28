import { useQuery } from '@tanstack/react-query';
import { Heart, ImageOff, TrendingDown } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { CardFavoriteButton } from '@web/components/listings/CardFavoriteButton';
import { ListingCardSkeleton } from '@web/components/listings/ListingCard';
import { SavedSearchesSection } from '@web/components/notifications/SavedSearchesSection';
import { Button, buttonClass, Card, EmptyState, FadeInImage, Money, PageTitle } from '@web/components/ui';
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
    <li className="relative">
      <Link to={`/items/${item.listingId}`} className="flex flex-col gap-2.5 text-inherit no-underline">
        <div className="relative flex aspect-[4/5] w-full overflow-hidden rounded-tile bg-sunken">
          {item.thumbUrl ? (
            <FadeInImage src={item.thumbUrl} alt="" loading="lazy" fallback={<NoPhoto />} className="size-full object-cover" />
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
        <div className="flex flex-col gap-0.5 px-0.5">
          <h2 className="line-clamp-1 text-subhead font-semibold text-ink">{item.titleAr}</h2>
          <p className="line-clamp-1 text-caption text-ink-muted">
            <bdi dir="ltr" className="font-semibold text-ink">{item.sizeLabel}</bdi> · {item.area}
          </p>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="text-heading font-bold text-ink"><Money agorot={item.currentPriceAgorot} /></span>
            {item.hasPriceDrop && (
              <span className="text-caption text-ink-muted line-through"><Money agorot={item.lastSeenPriceAgorot} /></span>
            )}
          </p>
        </div>
      </Link>
      <CardFavoriteButton listingId={item.listingId} title={item.titleAr} />
    </li>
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
    return (
      <EmptyState icon={Heart} title="لا توجد قطع محفوظة" action={<Link to="/" className={buttonClass()}>تصفّح القطع</Link>} />
    );
  }
  return (
    <ul className="grid list-none grid-cols-2 gap-x-3 gap-y-7 p-0 sm:grid-cols-3 sm:gap-x-5">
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
    <div className="space-y-8">
      <PageTitle icon={Heart}>المفضلة</PageTitle>
      {/* "حفظ البحث" on the browse page leads here with the active filters, so that form comes first then. */}
      {user && verified ? (
        <>
          {hasSavedPrefill && <SavedSearchesSection userId={user.id} initialQuery={initialQuery} initialFilters={prefill} />}
          <FavoritesGrid userId={user.id} />
          {!hasSavedPrefill && <SavedSearchesSection userId={user.id} initialQuery="" />}
        </>
      ) : (
        <EmptyState icon={Heart} title="سجّل الدخول لحفظ القطع" action={<Link to={SIGN_IN_AND_RETURN} className={buttonClass()}>سجّل الدخول للمتابعة</Link>} />
      )}
    </div>
  );
}
