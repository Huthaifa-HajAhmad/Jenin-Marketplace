import { useId, useRef, useState, type PointerEvent } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { ALLOWED_CATEGORIES, CATEGORY_SPECS, CONDITION_GRADES, CONDITION_META } from '@domain/listings/rules';
import type { CatalogSort } from '@shared/contracts/api';
import { OTHER_TOWN, TOWNS } from '@web/components/auth/towns';
import { Sheet, SheetClose, SheetContent, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@web/components/ui/shadcn/sheet';
import { Button, buttonClass, Field, Input, Select, SwitchRow } from '@web/components/ui';
import { DISCOUNT_STEPS } from '@web/components/listings/catalog-address';
import type { CatalogFilters } from '@web/components/listings/catalog-query';
import { formatCount } from '@web/lib/formatters';

const SORT_OPTIONS: ReadonlyArray<{ value: CatalogSort; label: string }> = [
  { value: 'newest', label: 'الأحدث أولاً' },
  { value: 'price_asc', label: 'السعر: من الأقل' },
  { value: 'price_desc', label: 'السعر: من الأعلى' },
];

const isKnownTown = (value: string) => (TOWNS as readonly string[]).includes(value);

/** How many filters inside the panel are active (sorting does not filter results). */
function countPanelFilters(filters: CatalogFilters, preferred: string): number {
  return [
    filters.condition !== 'all',
    filters.area.trim() !== '',
    filters.minPrice.trim() !== '' || filters.maxPrice.trim() !== '',
    filters.minDiscountPct > 0,
    filters.inspectedOnly,
    filters.negotiableOnly,
    filters.sort === 'newest' && preferred !== '',
  ].filter(Boolean).length;
}

type FilterChange = (patch: Partial<CatalogFilters>) => void;

function FilterTrigger({ active }: { active: number }) {
  return (
    <SheetTrigger className={buttonClass({ variant: 'ghost', className: 'relative size-11 shrink-0 rounded-full px-0' })}>
      <SlidersHorizontal className="size-5" aria-hidden="true" />
      <span className="sr-only">تصفية</span>
      {active > 0 && (
        <>
          <span className="sr-only">، {active} مفعّلة</span>
          <span aria-hidden="true" className="absolute -top-1 -end-1 flex size-5 items-center justify-center rounded-full bg-brand ring-1 ring-surface text-micro font-semibold text-canvas tabular-nums">
            {active}
          </span>
        </>
      )}
    </SheetTrigger>
  );
}

function TownFilterField({
  area,
  onChange,
}: {
  area: string;
  onChange: FilterChange;
}) {
  // Lives as long as the open panel, so closing it or clearing the filters forgets "other".
  const [isOther, setIsOther] = useState(false);
  const selectTown = (value: string) => {
    setIsOther(value === OTHER_TOWN);
    onChange({ area: value === OTHER_TOWN ? '' : value });
  };
  const showCustom = isOther || (area !== '' && !isKnownTown(area));
  const selectValue = showCustom ? OTHER_TOWN : area;
  return (
    <>
      <Field label="المنطقة" className="col-span-2">
        {(control) => (
          <Select {...control} value={selectValue} onChange={(e) => selectTown(e.target.value)}>
            <option value="">كل المناطق</option>
            {TOWNS.map((town) => (
              <option key={town} value={town}>{town}</option>
            ))}
            <option value={OTHER_TOWN}>{OTHER_TOWN}</option>
          </Select>
        )}
      </Field>
      {showCustom && (
        <Field label="اسم المنطقة" className="col-span-2">
          {(control) => (
            <Input
              {...control}
              value={area}
              onChange={(e) => onChange({ area: e.target.value })}
              placeholder="اكتب اسم البلدة أو القرية"
            />
          )}
        </Field>
      )}
    </>
  );
}

function PriceFilterFields({
  filters,
  onChange,
  priceRangeInvalid,
}: {
  filters: CatalogFilters;
  onChange: FilterChange;
  priceRangeInvalid: boolean;
}) {
  const errorId = useId();
  const invalidProps = priceRangeInvalid
    ? { 'aria-invalid': true as const, 'aria-describedby': errorId }
    : {};
  return (
    <>
      <Field label={<>أقل سعر (<bdi dir="ltr">₪</bdi>)</>}>
        {(control) => (
          <Input
            {...control}
            {...invalidProps}
            inputMode="decimal"
            value={filters.minPrice}
            onChange={(e) => onChange({ minPrice: e.target.value })}
          />
        )}
      </Field>
      <Field label={<>أعلى سعر (<bdi dir="ltr">₪</bdi>)</>}>
        {(control) => (
          <Input
            {...control}
            {...invalidProps}
            inputMode="decimal"
            value={filters.maxPrice}
            onChange={(e) => onChange({ maxPrice: e.target.value })}
          />
        )}
      </Field>
      {priceRangeInvalid && (
        <p id={errorId} role="alert" className="col-span-2 text-caption font-medium text-danger">
          أقل سعر يجب ألا يتجاوز أعلى سعر.
        </p>
      )}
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
  priceRangeInvalid,
}: {
  filters: CatalogFilters;
  onChange: FilterChange;
  preferred: string;
  onPreferredChange: (category: string) => void;
  priceRangeInvalid: boolean;
}) {
  return (
    <div className="grid flex-1 grid-cols-2 content-start gap-4 overflow-y-auto px-5 pb-5">
      <Field label="الترتيب" className="col-span-2">
        {(control) => (
          <Select {...control} value={filters.sort} onChange={(e) => onChange({ sort: e.target.value as CatalogSort })}>
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </Select>
        )}
      </Field>
      {filters.category === 'all' && filters.sort === 'newest' && (
        <Field label="تفضيل تصنيف" className="col-span-2">
          {(control) => (
            <Select {...control} value={preferred} onChange={(e) => onPreferredChange(e.target.value)}>
              <option value="">بدون تفضيل</option>
              {ALLOWED_CATEGORIES.map((id) => (
                <option key={id} value={id}>{CATEGORY_SPECS[id].labelAr}</option>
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
      <TownFilterField area={filters.area} onChange={onChange} />
      <PriceFilterFields filters={filters} onChange={onChange} priceRangeInvalid={priceRangeInvalid} />
      <div className="col-span-2 divide-y divide-line">
        <SwitchRow label="منتج مفحوص فقط" checked={filters.inspectedOnly} onChange={(inspectedOnly) => onChange({ inspectedOnly })} />
        <SwitchRow label="يقبل عروض الأسعار" checked={filters.negotiableOnly} onChange={(negotiableOnly) => onChange({ negotiableOnly })} />
      </div>
    </div>
  );
}

/** Only the heading drags, so scrolling through the filter fields never closes the sheet. */
function FilterHeader({ dismiss }: { dismiss: () => void }) {
  const drag = useRef<{ start: number; panel: HTMLElement } | null>(null);

  function finish(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current || !event.isPrimary) return;
    const { panel, start } = drag.current;
    drag.current = null;
    delete panel.dataset.dragging;
    if (event.type === 'pointerup' && event.clientY - start >= 80) dismiss();
    else panel.style.removeProperty('translate');
  }

  return (
    <SheetHeader
      className="relative max-lg:touch-none max-lg:select-none"
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0 || window.matchMedia('(min-width: 64rem)').matches) return;
        const panel = event.currentTarget.closest<HTMLElement>('[role="dialog"]');
        if (!panel) return;
        panel.dataset.dragging = '';
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { start: event.clientY, panel };
      }}
      onPointerMove={event => {
        if (!drag.current || !event.isPrimary || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        drag.current.panel.style.translate = `0 ${Math.max(0, event.clientY - drag.current.start)}px`;
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
    >
      <span aria-hidden="true" className="absolute inset-x-0 top-2 mx-auto h-1 w-10 rounded-full bg-line-strong lg:hidden" />
      <SheetTitle>تصفية</SheetTitle>
    </SheetHeader>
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
  priceRangeInvalid,
  total,
  onReset,
}: {
  filters: CatalogFilters;
  onChange: FilterChange;
  preferred: string;
  onPreferredChange: (category: string) => void;
  priceRangeInvalid: boolean;
  total: number | null;
  onReset: () => void;
}) {
  const [resets, setResets] = useState(0);
  const [open, setOpen] = useState(false);
  const active = countPanelFilters(filters, preferred);
  const handleReset = () => {
    setResets((count) => count + 1);
    onReset();
  };
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <FilterTrigger active={active} />
      <SheetContent side="adaptive" className="motion-safe:transition-[translate] data-[dragging]:transition-none">
        <FilterHeader dismiss={() => setOpen(false)} />
        <CatalogFilterFields
          key={resets}
          filters={filters}
          onChange={onChange}
          preferred={preferred}
          onPreferredChange={onPreferredChange}
          priceRangeInvalid={priceRangeInvalid}
        />
        <SheetFooter>
          <Button variant="ghost" onClick={handleReset} disabled={active === 0 && filters.sort === 'newest'}>مسح</Button>
          <SheetClose className={buttonClass({ className: 'flex-1' })}>
            عرض النتائج
            {total !== null && <bdi dir="ltr" className="tabular-nums">({formatCount(total)})</bdi>}
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
