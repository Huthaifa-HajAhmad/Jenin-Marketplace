import type { ReactNode } from 'react';
import { cartTotals } from '@web/components/cart/cart-totals';
import { Money } from '@web/components/ui';

function Line({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-subhead text-ink-muted">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** What the order costs with the chosen way of receiving it. */
export function CartSummary({ totals }: { totals: ReturnType<typeof cartTotals> }) {
  return (
    <div role="group" aria-label="ملخص الطلب" className="border-t border-line pt-4">
      <dl className="space-y-2">
        <Line label={<>القطع (<bdi dir="ltr" className="tabular-nums">{totals.itemCount}</bdi>)</>}>
          <Money agorot={totals.itemsAgorot} />
        </Line>
        <Line label="التوصيل">{totals.deliveryAgorot === 0 ? 'مجاني' : <Money agorot={totals.deliveryAgorot} />}</Line>
        <div className="flex items-baseline justify-between gap-3 border-t border-line pt-2 text-heading font-bold text-ink">
          <dt>الإجمالي</dt>
          <dd><Money agorot={totals.totalAgorot} /></dd>
        </div>
      </dl>
    </div>
  );
}
