import { useRef, useState } from 'react';
import { LayoutGrid, X } from 'lucide-react';
import { ALLOWED_CATEGORIES, CATEGORY_SPECS } from '@domain/listings/rules';
import type { CategoryChoice } from '@web/components/listings/category-art';
import { CategoryTile, TILE_BUTTON, TileFace } from '@web/components/listings/CategoryTile';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@web/components/ui/shadcn/sheet';
import { cn } from '@web/lib/cn';

/**
 * Three columns at normal text size: a 30% minimum leaves no room for a fourth.
 * The rem minimum grows with the reader's text size, so large text gets fewer columns.
 */
const GRID = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(4.75rem,30%)),1fr))] gap-related';

/**
 * The first circle of the category row (phones and tablets only) and the panel it opens, with every category in view.
 * The circle and the clear button stay at the start of the row while the categories scroll past behind them.
 * The circle grows with the reader's text size, up to 30% of the screen, so categories keep enough room beside it.
 */
export function CategorySheet({ value, onChange }: { value: string; onChange: (value: CategoryChoice) => void }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // The clear button disappears once pressed, so keyboard focus moves to the circle beside it.
  const clear = () => {
    onChange('all');
    triggerRef.current?.focus({ preventScroll: true });
  };
  const choose = (category: CategoryChoice) => {
    onChange(category);
    setOpen(false);
  };
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <div data-slot="category-controls" className="sticky start-0 z-10 flex shrink-0 items-start gap-tight bg-canvas ps-shell pe-tight sm:ps-tight lg:hidden">
        <SheetTrigger ref={triggerRef} className={cn(TILE_BUTTON, 'w-[min(5rem,30vw)] [overflow-wrap:anywhere]')}>
          <TileFace label="التصنيفات" circleClassName="size-[min(4.5rem,27vw)] bg-brand-soft text-brand">
            <LayoutGrid className="size-8" aria-hidden="true" />
          </TileFace>
        </SheetTrigger>
        {value !== 'all' && (
          <span className="flex h-[min(4.5rem,27vw)] shrink-0 items-center">
            <button
              type="button"
              aria-label="إلغاء التصنيف"
              onClick={clear}
              className="flex size-[44px] items-center justify-center rounded-full bg-sunken text-ink transition-colors duration-150 hover:bg-line"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </span>
        )}
      </div>
      <SheetContent side="adaptive" aria-describedby={undefined} onCloseAutoFocus={event => {
        // Focusing the pinned button normally can scroll back to the first category.
        event.preventDefault();
        triggerRef.current?.focus({ preventScroll: true });
      }}>
        <SheetHeader>
          <SheetTitle>التصنيفات</SheetTitle>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto overscroll-contain px-cluster pt-tight pb-cluster">
          <div className={GRID}>
            {ALLOWED_CATEGORIES.map((id) => (
              <CategoryTile
                key={id}
                category={id}
                label={CATEGORY_SPECS[id].labelAr}
                selected={id === value}
                onSelect={choose}
                className={`min-w-0 px-tight py-related [overflow-wrap:anywhere] ${id === value ? 'bg-brand-soft' : ''}`}
              />
            ))}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
