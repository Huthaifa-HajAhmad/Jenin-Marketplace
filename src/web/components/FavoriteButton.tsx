import { Heart } from 'lucide-react';
import { PHOTO_BUTTON, PHOTO_BUTTON_MESSAGE } from '@web/components/listings/photo-button';
import { useFavoriteToggle } from '@web/components/use-favorite-toggle';

// The outline and filled hearts cross-fade: the leaving one shrinks and blurs out.
const HEART_SHOWN = 'scale-100 opacity-100 blur-none';
const HEART_HIDDEN = 'scale-25 opacity-0 blur-[4px]';
const HEART_MOTION = 'absolute inset-0 size-5 transition-[opacity,transform,filter] duration-200 ease-swap';

function SwappingHeart({ filled }: { filled: boolean }) {
  return (
    <span className="relative size-5" aria-hidden="true">
      <Heart className={`${HEART_MOTION} ${filled ? HEART_HIDDEN : HEART_SHOWN}`} />
      <Heart className={`${HEART_MOTION} fill-danger text-danger ${filled ? HEART_SHOWN : HEART_HIDDEN}`} />
    </span>
  );
}

/** A round heart that sits on the product photo. */
export function FavoriteButton({ listingId }: { listingId: string }) {
  const { isFavorited, toggle } = useFavoriteToggle(listingId);

  return (
    <div className="relative">
      <button
        type="button"
        aria-pressed={isFavorited}
        aria-label={isFavorited ? 'في المفضلة' : 'إضافة للمفضلة'}
        disabled={toggle.isPending}
        onClick={() => toggle.mutate()}
        className={PHOTO_BUTTON}
      >
        <SwappingHeart filled={isFavorited} />
      </button>
      {toggle.error && <span role="alert" className={`${PHOTO_BUTTON_MESSAGE} text-danger`}>{toggle.error.message}</span>}
    </div>
  );
}
