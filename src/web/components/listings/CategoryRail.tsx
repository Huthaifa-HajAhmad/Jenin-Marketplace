import { useLayoutEffect, useRef } from 'react';
import { ALLOWED_CATEGORIES, CATEGORY_SPECS } from '@domain/listings/rules';
import { CategoryArt, type CategoryChoice } from '@web/components/listings/category-art';

const CHOICES: ReadonlyArray<{ value: CategoryChoice; label: string }> = [
  { value: 'all', label: 'كل التصنيفات' },
  ...ALLOWED_CATEGORIES.map((id) => ({ value: id, label: CATEGORY_SPECS[id].labelAr })),
];

/** A sideways-scrolling row of round category pictures. It reaches the screen edges on phones. */
export function CategoryRail({ value, onChange }: { value: string; onChange: (value: CategoryChoice) => void }) {
  const railRef = useRef<HTMLDivElement>(null);

  // A shared link may choose a category that is off screen. Only the row moves:
  // scrollIntoView() could also move the page and lose the reader's place after Back.
  useLayoutEffect(() => {
    const rail = railRef.current!;
    const chosen = rail.querySelector('[aria-pressed="true"]');
    if (!chosen) return;
    const [row, item] = [rail.getBoundingClientRect(), chosen.getBoundingClientRect()];
    if (item.left < row.left) rail.scrollLeft += item.left - row.left;
    else if (item.right > row.right) rail.scrollLeft += item.right - row.right;
  }, [value]);

  return (
    <div
      ref={railRef}
      role="group"
      aria-label="التصنيفات"
      className="-mx-shell flex gap-related overflow-x-auto px-shell py-tight pointer-coarse:[scrollbar-width:none] sm:mx-0 sm:px-tight lg:grid lg:auto-cols-fr lg:grid-flow-col lg:gap-tight"
    >
      {CHOICES.map((choice) => {
        const selected = choice.value === value;
        return (
          <button
            key={choice.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(choice.value)}
            className="group flex w-20 shrink-0 flex-col items-center gap-related rounded-tile lg:w-auto lg:min-w-0 lg:[overflow-wrap:anywhere]"
          >
            <span
              className={`flex size-18 lg:size-16 items-center justify-center rounded-full bg-brand text-canvas motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out-strong motion-safe:group-active:scale-95 ${
                selected ? 'ring-2 ring-inset ring-canvas outline-2 outline-brand' : ''
              }`}
            >
              <CategoryArt category={choice.value} className="h-3/4" />
            </span>
            <span className={`text-center text-caption leading-tight ${selected ? 'font-bold text-ink' : 'font-medium text-ink-muted'}`}>
              {choice.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
