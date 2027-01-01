import { useState } from 'react';
import { LayoutGrid, X } from 'lucide-react';
import { ALLOWED_CATEGORIES, CATEGORY_SPECS } from '@domain/listings/rules';
import type { CategoryChoice } from '@web/components/listings/category-art';
import { CategoryTile } from '@web/components/listings/CategoryTile';
import { Button, buttonClass } from '@web/components/ui';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@web/components/ui/shadcn/sheet';

/**
 * Three columns at normal text size: a 30% minimum leaves no room for a fourth.
 * The rem minimum grows with the reader's text size, so large text gets fewer columns.
 */
const GRID = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(4.75rem,30%)),1fr))] gap-related';

/** The "عرض التصنيفات" button (phones and tablets only) and the panel with every category in view. */
export function CategorySheet({ value, onChange }: { value: string; onChange: (value: CategoryChoice) => void }) {
  const [open, setOpen] = useState(false);
  const choose = (category: CategoryChoice) => {
    onChange(category);
    setOpen(false);
  };
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <div className="flex flex-wrap items-center justify-between gap-tight lg:hidden">
        <SheetTrigger className={buttonClass({ variant: 'secondary', size: 'sm' })}>
          <LayoutGrid className="size-4 shrink-0" aria-hidden="true" />
          عرض التصنيفات
        </SheetTrigger>
        {value !== 'all' && (
          <Button size="sm" variant="ghost" onClick={() => onChange('all')}>
            <X className="size-4 shrink-0" aria-hidden="true" />
            إلغاء التصنيف
          </Button>
        )}
      </div>
      <SheetContent side="adaptive" aria-describedby={undefined}>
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
