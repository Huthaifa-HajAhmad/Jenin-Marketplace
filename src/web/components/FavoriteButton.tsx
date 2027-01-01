import { Heart } from 'lucide-react';
import { useState } from 'react';
import { PHOTO_BUTTON, PHOTO_BUTTON_MESSAGE } from '@web/components/listings/photo-button';
import { useFavoriteToggle } from '@web/components/use-favorite-toggle';

// The outline and filled hearts cross-fade: the leaving one shrinks and blurs out.
const HEART_SHOWN = 'scale-100 opacity-100 blur-none';
const HEART_HIDDEN = 'motion-safe:scale-25 opacity-0 motion-safe:blur-[4px]';
const HEART_MOTION = 'absolute inset-0 size-5 transition-[opacity,scale,filter] duration-200 ease-swap';

function SwappingHeart({ filled, pop }: { filled: boolean; pop: boolean }) {
  return (
    <span className={`relative size-5 ${pop ? 'motion-safe:animate-favorite-pop' : ''}`} aria-hidden="true">
      <Heart className={`${HEART_MOTION} ${filled ? HEART_HIDDEN : HEART_SHOWN}`} />
      <Heart className={`${HEART_MOTION} fill-danger text-danger ${filled ? HEART_SHOWN : HEART_HIDDEN}`} />
    </span>
  );
}

/** A round heart that sits on the product photo. */
export function FavoriteButton({ listingId }: { listingId: string }) {
  const { isFavorited, toggle } = useFavoriteToggle(listingId);
  // Only a heart the user has just saved pops, never one that loads already saved.
  const [poppedId, setPoppedId] = useState<string | null>(null);

  return (
    <div className="relative">
      <button
        type="button"
        aria-pressed={isFavorited}
        aria-label={isFavorited ? 'في المفضلة' : 'إضافة للمفضلة'}
        disabled={toggle.isPending}
        onClick={() => {
          setPoppedId(isFavorited ? null : listingId);
          toggle.mutate();
        }}
        className={PHOTO_BUTTON}
      >
        <SwappingHeart filled={isFavorited} pop={isFavorited && poppedId === listingId} />
      </button>
      {toggle.error && <span role="alert" className={`${PHOTO_BUTTON_MESSAGE} text-danger`}>{toggle.error.message}</span>}
    </div>
  );
}
