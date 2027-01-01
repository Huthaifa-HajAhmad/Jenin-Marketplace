import { useLayoutEffect, useRef } from 'react';
import { ALLOWED_CATEGORIES, CATEGORY_SPECS } from '@domain/listings/rules';
import type { CategoryChoice } from '@web/components/listings/category-art';
import { CategorySheet } from '@web/components/listings/CategorySheet';
import { CategoryTile } from '@web/components/listings/CategoryTile';

const CHOICES: ReadonlyArray<{ value: CategoryChoice; label: string }> = [
  { value: 'all', label: 'كل التصنيفات' },
  ...ALLOWED_CATEGORIES.map((id) => ({ value: id, label: CATEGORY_SPECS[id].labelAr })),
];

/**
 * A sideways-scrolling row of round category pictures. It reaches the screen edges on phones.
 * Below 1024px a button under the row opens every category at once.
 */
export function CategoryRail({ value, onChange }: { value: string; onChange: (value: CategoryChoice) => void }) {
  const railRef = useRef<HTMLDivElement>(null);

  // A shared link may choose a category that is off screen. Only the row moves:
  // scrollIntoView() could also move the page and lose the reader's place after Back.
  useLayoutEffect(() => {
    const rail = railRef.current!;
    const chosen = rail.querySelector('[aria-pressed="true"]');
    if (!chosen) return;
    const [row, item] = [rail.getBoundingClientRect(), chosen.getBoundingClientRect()];
    const inset = parseFloat(getComputedStyle(rail).paddingInlineStart) || 0;
    if (item.left < row.left + inset) rail.scrollLeft += item.left - row.left - inset;
    else if (item.right > row.right - inset) rail.scrollLeft += item.right - row.right + inset;
  }, [value]);

  return (
    <div className="flex flex-col gap-tight">
      <div
        ref={railRef}
        role="group"
        aria-label="التصنيفات"
        className="horizontal-controls -mx-shell flex gap-related overflow-x-auto px-shell py-tight sm:mx-0 sm:px-tight lg:grid lg:auto-cols-fr lg:grid-flow-col lg:gap-tight"
      >
        {CHOICES.map((choice) => (
          <CategoryTile
            key={choice.value}
            category={choice.value}
            label={choice.label}
            selected={choice.value === value}
            onSelect={onChange}
            className="w-20 shrink-0 lg:w-auto lg:min-w-0 lg:[overflow-wrap:anywhere]"
            circleClassName="lg:size-16"
          />
        ))}
      </div>
      <CategorySheet value={value} onChange={onChange} />
    </div>
  );
}
