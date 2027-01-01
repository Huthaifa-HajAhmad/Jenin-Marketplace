import type { ReactNode } from 'react';
import { CategoryArt, type CategoryChoice } from '@web/components/listings/category-art';
import { cn } from '@web/lib/cn';

/** Shared by every button that shows a TileFace. `group` lets the circle react when the button is pressed. */
export const TILE_BUTTON = 'group flex flex-col items-center gap-related rounded-tile';

/** A round picture with its name below, drawn inside a button that uses TILE_BUTTON. */
export function TileFace({ label, selected = false, circleClassName, children }: {
  label: string;
  selected?: boolean;
  circleClassName?: string;
  children: ReactNode;
}) {
  return (
    <>
      <span
        className={cn(
          'flex size-18 items-center justify-center rounded-full bg-brand text-canvas motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out-strong motion-safe:group-active:scale-95',
          selected && 'ring-2 ring-inset ring-canvas outline-2 outline-brand',
          circleClassName,
        )}
      >
        {children}
      </span>
      <span className={cn('text-center text-caption leading-tight', selected ? 'font-bold text-ink' : 'font-medium text-ink-muted')}>
        {label}
      </span>
    </>
  );
}

/** One round category picture with its name below. The parent decides its width. */
export function CategoryTile({
  category,
  label,
  selected,
  onSelect,
  className,
  circleClassName,
}: {
  category: CategoryChoice;
  label: string;
  selected: boolean;
  onSelect: (category: CategoryChoice) => void;
  className?: string;
  circleClassName?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(category)}
      className={cn(TILE_BUTTON, className)}
    >
      <TileFace label={label} selected={selected} circleClassName={circleClassName}>
        <CategoryArt category={category} className="h-3/4" />
      </TileFace>
    </button>
  );
}
