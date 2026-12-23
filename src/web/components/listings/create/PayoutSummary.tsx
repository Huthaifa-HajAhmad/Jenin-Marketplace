import { useState } from 'react';
import { CheckCircle2, ChevronUp } from 'lucide-react';
import type { DiscountValidationResult, ProceedsCalculationResult, ServiceMode } from '@domain/pricing/fees';
import { Money } from '@web/components/ui';

/** A valid discount is a detail row; an invalid one is an error that always shows. */
function DiscountNote({ discount, detailVisibility }: { discount: DiscountValidationResult; detailVisibility: string }) {
  return (
    <p className={`text-caption ${discount.valid ? `text-brand ${detailVisibility}` : 'font-medium text-danger'}`}>
      {discount.valid ? (
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <CheckCircle2 className="size-4" aria-hidden="true" />
          نسبة الخصم مطابقة: {discount.discountPct}%
        </span>
      ) : (
        discount.error
      )}
    </p>
  );
}

/** The net payout row; on small screens it also holds the button that opens the fee rows. */
function NetPayoutRow({ hasPrice, netAgorot, expanded, onToggle }: {
  hasPrice: boolean;
  netAgorot: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 lg:border-t lg:border-line lg:pt-2">
      <dt className="font-bold text-ink">صافي ربحك</dt>
      <dd className="flex items-center gap-2 text-heading font-bold text-brand">
        {hasPrice ? <Money agorot={netAgorot} showDecimals /> : <span className="text-caption font-normal text-ink-muted">بعد إدخال السعر</span>}
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? 'إخفاء التفاصيل' : 'عرض التفاصيل'}
          onClick={onToggle}
          className="flex size-11 items-center justify-center rounded-full text-ink-muted hover:bg-sunken lg:hidden"
        >
          <ChevronUp className={`size-5 transition-transform duration-200 ease-out-strong ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      </dd>
    </div>
  );
}

/**
 * Fees and net payout. From 1024px it is a sticky side card; below that, once a
 * price is typed, it is one compact bar fixed above the bottom dock, and the fee rows open on demand.
 * Each amount is rendered once, whatever the screen size.
 */
export function PayoutSummary({
  isDonation,
  serviceMode,
  proceeds,
  discount,
  hasPrice,
}: {
  isDonation: boolean;
  serviceMode: ServiceMode;
  proceeds: ProceedsCalculationResult;
  discount: DiscountValidationResult | null;
  hasPrice: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const detailVisibility = expanded ? '' : 'max-lg:hidden';

  return (
    <aside
      aria-labelledby="payout-title"
      className={`${hasPrice ? '' : 'max-lg:hidden'} z-30 space-y-3 bg-surface p-4 shadow-raised max-md:fixed max-md:inset-x-0 max-md:bottom-[calc(4rem+max(env(safe-area-inset-bottom),0.25rem))] max-md:rounded-none max-md:border-t max-md:border-line md:max-lg:fixed md:max-lg:inset-x-4 md:max-lg:bottom-24 md:max-lg:rounded-card lg:sticky lg:top-20 lg:rounded-card lg:p-5`}
    >
      <h2 id="payout-title" className="text-heading font-bold text-ink max-lg:sr-only">ملخص أرباحك</h2>
      {isDonation ? (
        <p className="text-caption text-donation">التبرع بلا عمولة: <Money agorot={0} /></p>
      ) : (
        <>
          {discount && <DiscountNote discount={discount} detailVisibility={detailVisibility} />}
          <dl className="space-y-2 text-body">
            <div className={`flex items-center justify-between ${detailVisibility}`}>
              <dt className="text-ink-muted">سعر البيع</dt>
              <dd className="font-semibold"><Money agorot={proceeds.grossAgorot} showDecimals /></dd>
            </div>
            <div className={`flex items-center justify-between ${detailVisibility}`}>
              <dt className="text-ink-muted">
                {serviceMode === 'managed' ? 'رسوم خلّيها علينا' : 'عمولة المنصة'} (<bdi dir="ltr">{serviceMode === 'managed' ? '20%' : '5%'}</bdi>)
              </dt>
              <dd className="font-semibold text-accent"><Money agorot={proceeds.feeAgorot} showDecimals /></dd>
            </div>
            <NetPayoutRow
              hasPrice={hasPrice}
              netAgorot={proceeds.netProceedsBeforeInboundAgorot}
              expanded={expanded}
              onToggle={() => setExpanded((v) => !v)}
            />
          </dl>
        </>
      )}
    </aside>
  );
}
