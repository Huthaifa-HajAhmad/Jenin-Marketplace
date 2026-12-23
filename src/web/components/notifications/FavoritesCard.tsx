import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Heart, TrendingDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { InlineError } from '@web/components/InlineMessages';
import { Badge, Button, buttonClass, Card, EmptyState, Money } from '@web/components/ui';
import { fetchFavorites, removeFavoriteApi, type FavoriteItemDto } from '@web/lib/notification-api';
import { queryKeys } from '@web/lib/query-keys';

function FavoriteRow({ fav, removing, onRemove }: { fav: FavoriteItemDto; removing: boolean; onRemove: () => void }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-tile bg-sunken p-3">
      <div className="flex min-w-0 items-center gap-3">
        {fav.thumbUrl && <img src={fav.thumbUrl} alt={fav.titleAr} className="size-12 shrink-0 rounded-control object-cover" />}
        <div className="min-w-0 space-y-1">
          <Link
            to={`/items/${fav.listingId}`}
            className="block truncate text-subhead font-semibold text-ink no-underline hover:text-brand hover:underline"
          >
            {fav.titleAr}
          </Link>
          <div className="flex flex-wrap items-center gap-2 text-caption text-ink-muted">
            <Money agorot={fav.currentPriceAgorot} className="font-semibold text-ink" />
            <span>
              • مقاس{' '}
              <bdi dir="ltr" className="tabular-nums">
                {fav.sizeLabel}
              </bdi>
            </span>
            <span>• {fav.area}</span>
            {fav.hasPriceDrop && (
              <Badge tone="brand" icon={TrendingDown}>
                انخفض{' '}
                <bdi dir="ltr" className="tabular-nums">
                  {fav.priceDropPct}%
                </bdi>
              </Badge>
            )}
          </div>
        </div>
      </div>
      <Button variant="ghost" size="sm" disabled={removing} onClick={onRemove} className="text-danger hover:bg-danger-soft">
        إزالة
      </Button>
    </li>
  );
}

/** The user's favourite items, with a price-drop badge and a remove button on each. */
export function FavoritesCard({ userId }: { userId: string | null }) {
  const qc = useQueryClient();
  const { data: favData } = useQuery({ queryKey: queryKeys.favorites(userId), queryFn: fetchFavorites });
  const [favError, setFavError] = useState<string | null>(null);
  const removeFav = useMutation({
    mutationFn: (listingId: string) => removeFavoriteApi(listingId),
    onSuccess: () => {
      setFavError(null);
      void qc.invalidateQueries({ queryKey: ['favorites'] });
      void qc.invalidateQueries({ queryKey: ['favorite-status'] });
    },
    onError: (err: Error) => setFavError(err.message),
  });
  const favorites = favData?.items ?? [];
  return (
    <Card className="space-y-4">
      <div className="flex items-center gap-2">
        <Heart className="size-5 shrink-0 text-danger" aria-hidden="true" />
        <h2 className="m-0 text-heading font-bold text-ink">المفضلة وتنبيهات انخفاض السعر</h2>
      </div>
      {favError && <InlineError>{favError}</InlineError>}
      {favorites.length === 0 ? (
        <EmptyState
          icon={Heart}
          title="لا توجد قطع في مفضلتك حالياً"
          headingLevel={3}
          action={
            <Link to="/" className={buttonClass({ variant: 'secondary', size: 'sm' })}>
              تصفّح القطع
            </Link>
          }
        />
      ) : (
        <ul className="m-0 list-none space-y-2.5 p-0">
          {favorites.map((fav) => (
            <FavoriteRow key={fav.listingId} fav={fav} removing={removeFav.isPending} onRemove={() => removeFav.mutate(fav.listingId)} />
          ))}
        </ul>
      )}
    </Card>
  );
}
