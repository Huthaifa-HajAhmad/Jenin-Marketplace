import { CategoryArt, type CategoryChoice } from '@web/components/listings/category-art';
import { cn } from '@web/lib/cn';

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
      className={cn('group flex flex-col items-center gap-related rounded-tile', className)}
    >
      <span
        className={cn(
          'flex size-18 items-center justify-center rounded-full bg-brand text-canvas motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out-strong motion-safe:group-active:scale-95',
          selected && 'ring-2 ring-inset ring-canvas outline-2 outline-brand',
          circleClassName,
        )}
      >
        <CategoryArt category={category} className="h-3/4" />
      </span>
      <span className={cn('text-center text-caption leading-tight', selected ? 'font-bold text-ink' : 'font-medium text-ink-muted')}>
        {label}
      </span>
    </button>
  );
}
