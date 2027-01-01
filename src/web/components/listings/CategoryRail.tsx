import { useLayoutEffect, useRef } from 'react';
import { ALLOWED_CATEGORIES, CATEGORY_SPECS } from '@domain/listings/rules';
import type { CategoryChoice } from '@web/components/listings/category-art';
import { CategorySheet } from '@web/components/listings/CategorySheet';
import { CategoryTile } from '@web/components/listings/CategoryTile';
import { cn } from '@web/lib/cn';

const CHOICES: ReadonlyArray<{ value: CategoryChoice; label: string }> = [
  { value: 'all', label: 'كل التصنيفات' },
  ...ALLOWED_CATEGORIES.map((id) => ({ value: id, label: CATEGORY_SPECS[id].labelAr })),
];

/**
 * Scrolls the row just enough to show a category. Only the row moves:
 * scrollIntoView() could also move the page and lose the reader's place after Back.
 */
function reveal(rail: HTMLElement, tile: Element) {
  const [row, item] = [rail.getBoundingClientRect(), tile.getBoundingClientRect()];
  // The page reads right to left, so the row starts on the right, where the pinned controls cover it.
  const pinned = rail.querySelector<HTMLElement>('[data-slot="category-controls"]')!;
  const start = row.right - pinned.offsetWidth;
  const end = row.left + (parseFloat(getComputedStyle(pinned.parentElement!).paddingInlineEnd) || 0);
  let move = Math.min(0, item.left - end);
  // With very large text a category can be wider than the free space. Its start matters more than its end.
  if (item.right - move > start) move = item.right - start;
  rail.scrollLeft += move;
}

/**
 * A sideways-scrolling row of round category pictures. It reaches the screen edges on phones.
 * Below 1024px its first circle opens every category at once and stays in place while the row scrolls.
 */
export function CategoryRail({ value, onChange }: { value: string; onChange: (value: CategoryChoice) => void }) {
  const railRef = useRef<HTMLDivElement>(null);

  // A shared link may choose a category that is off screen.
  useLayoutEffect(() => {
    const rail = railRef.current!;
    if (value === 'all') {
      rail.scrollLeft = 0;
      return;
    }
    const chosen = rail.querySelector('[aria-pressed="true"]');
    if (chosen) reveal(rail, chosen);
  }, [value]);

  return (
    <div
      ref={railRef}
      role="group"
      aria-label="التصنيفات"
      // Browsers do not notice that the pinned controls cover a category reached with the Tab key.
      // Keyboard focus only: moving the row under a finger or a mouse could make the press miss.
      onFocus={(event) => {
        if (event.target.matches('[aria-pressed]:focus-visible') && event.currentTarget.contains(event.target)) {
          reveal(event.currentTarget, event.target);
        }
      }}
      className="horizontal-controls -mx-shell overflow-x-auto py-tight sm:mx-0"
    >
      {/* As wide as all the categories together: Safari keeps the pinned controls in place only inside such a box. */}
      <div className="flex w-max gap-related pe-shell sm:pe-tight lg:grid lg:w-auto lg:auto-cols-fr lg:grid-flow-col lg:gap-tight lg:px-tight">
        <CategorySheet value={value} onChange={onChange} />
        {CHOICES.map((choice) => (
          <CategoryTile
            key={choice.value}
            category={choice.value}
            label={choice.label}
            selected={choice.value === value}
            onSelect={onChange}
            className={cn('w-20 shrink-0 lg:w-auto lg:min-w-0 lg:[overflow-wrap:anywhere]', choice.value === 'all' && 'max-lg:hidden')}
            circleClassName="lg:size-16"
          />
        ))}
      </div>
    </div>
  );
}
