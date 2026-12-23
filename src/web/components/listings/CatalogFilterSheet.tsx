import { SlidersHorizontal } from 'lucide-react';
import { ALLOWED_CATEGORIES, CATEGORY_SPECS, CONDITION_GRADES, CONDITION_META } from '@domain/listings/rules';
import { Sheet, SheetClose, SheetContent, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@web/components/ui/shadcn/sheet';
import { Button, buttonClass, Field, Input, Select, SwitchRow } from '@web/components/ui';
import type { CatalogFilters } from '@web/components/listings/catalog-query';
import { formatCount } from '@web/lib/formatters';

const DISCOUNT_STEPS = [0, 15, 25, 40, 50] as const;

/** How many of the filters inside the panel are set, for the badge on the button. */
function countPanelFilters(filters: CatalogFilters, preferred: string): number {
  return [
    filters.condition !== 'all',
    filters.area.trim() !== '',
    filters.minPrice.trim() !== '' || filters.maxPrice.trim() !== '',
    filters.minDiscountPct > 0,
    filters.inspectedOnly,
    filters.negotiableOnly,
    preferred !== '',
  ].filter(Boolean).length;
}

type FilterChange = (patch: Partial<CatalogFilters>) => void;

function FilterTrigger({ active }: { active: number }) {
  return (
    <SheetTrigger className={buttonClass({ variant: 'secondary', className: 'relative shrink-0 rounded-full max-sm:w-11 max-sm:px-0' })}>
      <SlidersHorizontal className="size-4" aria-hidden="true" />
      <span className="max-sm:sr-only">تصفية</span>
      {active > 0 && (
        <>
          <span className="sr-only">، {active} مفعّلة</span>
          <span aria-hidden="true" className="absolute -top-1 -end-1 flex size-5 items-center justify-center rounded-full bg-ink text-micro font-semibold text-canvas tabular-nums">
            {active}
          </span>
        </>
      )}
    </SheetTrigger>
  );
}

function PriceFilterFields({ filters, onChange }: { filters: CatalogFilters; onChange: FilterChange }) {
  return (
    <>
      <Field label={<>أقل سعر (<bdi dir="ltr">₪</bdi>)</>}>
        {(control) => <Input {...control} inputMode="decimal" value={filters.minPrice} onChange={(e) => onChange({ minPrice: e.target.value })} />}
      </Field>
      <Field label={<>أعلى سعر (<bdi dir="ltr">₪</bdi>)</>}>
        {(control) => <Input {...control} inputMode="decimal" value={filters.maxPrice} onChange={(e) => onChange({ maxPrice: e.target.value })} />}
      </Field>
      {filters.sellerChannel !== 'personal' && (
        <Field label="أقل خصم" className="col-span-2">
          {(control) => (
            <Select {...control} value={String(filters.minDiscountPct)} onChange={(e) => onChange({ minDiscountPct: Number(e.target.value) })}>
              {DISCOUNT_STEPS.map((pct) => (
                <option key={pct} value={pct}>{pct === 0 ? 'أي خصم' : `\u2066${pct}%+\u2069`}</option>
              ))}
            </Select>
          )}
        </Field>
      )}
    </>
  );
}

function CatalogFilterFields({
  filters,
  onChange,
  preferred,
  onPreferredChange,
}: {
  filters: CatalogFilters;
  onChange: FilterChange;
  preferred: string;
  onPreferredChange: (category: string) => void;
}) {
  return (
    <div className="grid flex-1 grid-cols-2 content-start gap-4 overflow-y-auto px-5 pb-5">
      {filters.category === 'all' && (
        <Field label="الترتيب" className="col-span-2">
          {(control) => (
            <Select {...control} value={preferred} onChange={(e) => onPreferredChange(e.target.value)}>
              <option value="">الأحدث أولاً</option>
              {ALLOWED_CATEGORIES.map((id) => (
                <option key={id} value={id}>{CATEGORY_SPECS[id].labelAr} أولاً</option>
              ))}
            </Select>
          )}
        </Field>
      )}
      <Field label="الحالة" className="col-span-2">
        {(control) => (
          <Select {...control} value={filters.condition} onChange={(e) => onChange({ condition: e.target.value })}>
            <option value="all">كل الحالات</option>
            {CONDITION_GRADES.map((grade) => (
              <option key={grade} value={grade}>{CONDITION_META[grade].ar}</option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="المنطقة" className="col-span-2">
        {(control) => <Input {...control} value={filters.area} onChange={(e) => onChange({ area: e.target.value })} placeholder="قباطية" />}
      </Field>
      <PriceFilterFields filters={filters} onChange={onChange} />
      <div className="col-span-2 divide-y divide-line">
        <SwitchRow label="منتج مفحوص فقط" checked={filters.inspectedOnly} onChange={(inspectedOnly) => onChange({ inspectedOnly })} />
        <SwitchRow label="يقبل عروض الأسعار" checked={filters.negotiableOnly} onChange={(negotiableOnly) => onChange({ negotiableOnly })} />
      </div>
    </div>
  );
}

/**
 * The "تصفية" button and the panel it opens: from the bottom on phones,
 * from the inline end (the left in Arabic) on desktop. Results update live behind it.
 */
export function CatalogFilterSheet({
  filters,
  onChange,
  preferred,
  onPreferredChange,
  total,
  onReset,
}: {
  filters: CatalogFilters;
  onChange: FilterChange;
  preferred: string;
  onPreferredChange: (category: string) => void;
  total: number | null;
  onReset: () => void;
}) {
  const active = countPanelFilters(filters, preferred);
  return (
    <Sheet>
      <FilterTrigger active={active} />
      <SheetContent side="adaptive">
        <SheetHeader>
          <SheetTitle>تصفية</SheetTitle>
        </SheetHeader>
        <CatalogFilterFields filters={filters} onChange={onChange} preferred={preferred} onPreferredChange={onPreferredChange} />
        <SheetFooter>
          <Button variant="ghost" onClick={onReset} disabled={active === 0}>مسح</Button>
          <SheetClose className={buttonClass({ className: 'flex-1' })}>
            عرض النتائج
            {total !== null && <bdi dir="ltr" className="tabular-nums">({formatCount(total)})</bdi>}
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
