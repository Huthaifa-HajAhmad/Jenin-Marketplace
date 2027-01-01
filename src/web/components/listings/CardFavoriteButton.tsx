import { Heart } from 'lucide-react';
import { useState } from 'react';
import { useCardFavorite } from '@web/components/listings/use-card-favorite';

/**
 * Heart on a browse card, for buyers the server lets save favourites: a verified
 * phone plus the age confirmation. Every card reads the same favourites list, so the
 * whole grid costs one request instead of one per card. The heart stays disabled
 * until that list arrives, so a tap always knows whether to save or remove.
 */
export function CardFavoriteButton({ listingId, title }: { listingId: string; title: string }) {
  const { userId, favorites, isSaved, toggle } = useCardFavorite(listingId);
  // Only a heart the user has just saved pops, never one that loads already saved.
  const [poppedId, setPoppedId] = useState<string | null>(null);

  if (userId === null) return null;
  // While the request runs, show the state the tap asked for.
  const shown = toggle.isPending ? !isSaved : isSaved;
  return (
    <>
      <button
        type="button"
        aria-pressed={isSaved}
        aria-label={isSaved ? `إزالة ${title} من المفضلة` : `إضافة ${title} للمفضلة`}
        disabled={!favorites.isSuccess || toggle.isPending}
        onClick={() => {
          setPoppedId(isSaved ? null : listingId);
          toggle.mutate();
        }}
        className="absolute end-1 top-1 flex size-11 items-center justify-center rounded-full text-ink"
      >
        <span className="flex size-8 items-center justify-center rounded-full bg-surface/90 shadow-segment backdrop-blur motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out-strong motion-safe:active:scale-90">
          <Heart
            className={`size-4 transition-[color,fill] duration-200 ${shown ? 'fill-danger text-danger' : 'fill-transparent'} ${
              shown && poppedId === listingId ? 'motion-safe:animate-favorite-pop' : ''
            }`}
            aria-hidden="true"
          />
        </span>
      </button>
      {toggle.error && (
        <p role="alert" className="absolute inset-x-1 top-12 rounded-tile bg-danger-soft px-2.5 py-1.5 text-micro font-medium text-danger shadow-segment">
          {toggle.error.message}
        </p>
      )}
    </>
  );
}
