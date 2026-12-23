import { Heart } from 'lucide-react';
import { Button } from '@web/components/ui';
import { useFavoriteToggle } from '@web/components/use-favorite-toggle';

export interface FavoriteButtonProps {
  listingId: string;
  className?: string;
}

// The outline and filled hearts cross-fade: the leaving one shrinks and blurs out.
const HEART_SHOWN = 'scale-100 opacity-100 blur-none';
const HEART_HIDDEN = 'scale-25 opacity-0 blur-[4px]';
const HEART_MOTION = 'absolute inset-0 size-4 transition-[opacity,transform,filter] duration-200 ease-swap';

function SwappingHeart({ filled }: { filled: boolean }) {
  return (
    <span className="relative size-4" aria-hidden="true">
      <Heart className={`${HEART_MOTION} ${filled ? HEART_HIDDEN : HEART_SHOWN}`} />
      <Heart className={`${HEART_MOTION} fill-current ${filled ? HEART_SHOWN : HEART_HIDDEN}`} />
    </span>
  );
}

export function FavoriteButton({ listingId, className = '' }: FavoriteButtonProps) {
  const { isFavorited, toggle } = useFavoriteToggle(listingId);

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        variant={isFavorited ? 'tonal' : 'secondary'}
        aria-pressed={isFavorited}
        disabled={toggle.isPending}
        onClick={() => toggle.mutate()}
        fullWidthOnMobile
        className={isFavorited ? `text-danger ${className}` : className}
      >
        <SwappingHeart filled={isFavorited} />
        {isFavorited ? 'في المفضلة' : 'إضافة للمفضلة'}
      </Button>
      {toggle.error && (
        <span role="alert" className="text-caption text-danger">
          {toggle.error.message}
        </span>
      )}
    </div>
  );
}
