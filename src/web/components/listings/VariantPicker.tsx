import type { ListingVariantDto } from '@web/lib/api';
import { cn } from '@web/lib/cn';

function stockLabel({ availableStock, physicalStock, activeReservedQty, isInspectionReserved }: ListingVariantDto): string {
  if (availableStock < 1) {
    if (isInspectionReserved) return 'محجوز للفحص';
    // The piece is still there, but another buyer's order or checkout holds it.
    return physicalStock > 0 && activeReservedQty > 0 ? 'محجوز حالياً' : 'غير متوفر';
  }
  const label = availableStock === 1 ? 'بقيت قطعة واحدة' : `المتوفر: ${availableStock}`;
  return isInspectionReserved ? `${label} (قطعة محجوزة للفحص)` : label;
}

/** The stock of the chosen size. The outer element stays in place, so screen readers announce a change. */
function StockLine({ variant }: { variant: ListingVariantDto }) {
  const isLow = variant.availableStock === 1;
  return (
    <p aria-live="polite" className={cn('text-caption font-medium text-ink-muted', isLow && 'text-accent')}>
      <span key={variant.id} className="inline-block animate-reveal">{stockLabel(variant)}</span>
    </p>
  );
}

function SizeButton({ variant, isActive, showColor, onSelect }: {
  variant: ListingVariantDto;
  isActive: boolean;
  showColor: boolean;
  onSelect: () => void;
}) {
  const isGone = variant.availableStock < 1;
  return (
    // A size that is gone can still be opened, so the buyer can read why.
    <button
      type="button"
      aria-label={`${variant.sizeLabel} · ${variant.colorAr} · ${stockLabel(variant)}`}
      aria-pressed={isActive}
      onClick={onSelect}
      className={cn(
        'flex min-h-12 min-w-14 flex-col items-center justify-center rounded-control px-group py-tight ring-1 ring-inset transition-[scale,background-color,color,box-shadow] duration-150 ease-out-strong motion-safe:active:scale-95',
        isGone ? 'bg-sunken text-ink-muted ring-line' : 'bg-surface text-ink ring-line-strong hover:bg-sunken',
        isActive && !isGone && 'bg-brand text-canvas ring-brand hover:bg-brand-hover',
        isActive && isGone && 'ring-2 ring-brand',
      )}
    >
      <bdi dir="ltr" className={cn('text-subhead font-semibold', isGone && 'line-through')}>{variant.sizeLabel}</bdi>
      {showColor && <span className="text-micro">{variant.colorAr}</span>}
    </button>
  );
}

/** Size buttons when there is a choice, and the stock of the chosen size when it is worth a line. */
export function VariantPicker({ variants, active, onSelect, isShop }: {
  isShop: boolean;
  variants: ListingVariantDto[];
  active: ListingVariantDto;
  onSelect: (variantId: string) => void;
}) {
  if (variants.length < 2) {
    // A personal sale normally has one piece. Shops also show the last-piece notice.
    const isPlainSingle = !isShop && active.availableStock === 1 && !active.isInspectionReserved;
    return isPlainSingle ? null : <StockLine variant={active} />;
  }
  const hasColors = new Set(variants.map((variant) => variant.colorAr)).size > 1;
  return (
    <div className="space-y-related">
      <fieldset className="border-0 p-0">
        <legend className="mb-related text-subhead font-semibold text-ink">المقاس</legend>
        <div className="flex flex-wrap gap-related">
          {variants.map((variant) => (
            <SizeButton
              key={variant.id}
              variant={variant}
              isActive={variant.id === active.id}
              showColor={hasColors}
              onSelect={() => onSelect(variant.id)}
            />
          ))}
        </div>
      </fieldset>
      <StockLine variant={active} />
    </div>
  );
}
