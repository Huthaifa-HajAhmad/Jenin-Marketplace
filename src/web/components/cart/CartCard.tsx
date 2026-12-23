import { ShoppingBag } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cartTotals } from '@web/components/cart/cart-totals';
import { CartGroups } from '@web/components/cart/CartGroups';
import { CartSummary } from '@web/components/cart/CartSummary';
import { FulfillmentChooser } from '@web/components/cart/FulfillmentChooser';
import type { CartCheckoutState } from '@web/components/cart/use-cart-checkout';
import { Card, EmptyState, buttonClass } from '@web/components/ui';

/** The cart: items per seller, then how to receive them, the total and the button that starts the hold. */
export function CartCard({ page }: { page: CartCheckoutState }) {
  const { groups, activeMethod, support, start, parcelFeeAgorot } = page;
  if (groups.length === 0) {
    return (
      <Card aria-labelledby="cart-title" className="space-y-5">
        <h1 id="cart-title" className="text-title font-bold text-ink">سلة المشتريات</h1>
        <EmptyState
          icon={ShoppingBag}
          title="سلتك فارغة"
          action={<Link to="/" className={buttonClass()}>تصفّح القطع</Link>}
        />
      </Card>
    );
  }
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-6">
      <Card aria-labelledby="cart-title" className="space-y-5">
        <h1 id="cart-title" className="text-title font-bold text-ink">سلة المشتريات</h1>
        <CartGroups groups={groups} isHeld={page.session.activeSession !== null} onRemoved={page.onItemRemoved} />
      </Card>
      <Card className="lg:sticky lg:top-24">
        <FulfillmentChooser
          value={activeMethod}
          onChange={page.setFulfillmentMethod}
          support={support}
          parcelFeeAgorot={parcelFeeAgorot}
          canStart={support[activeMethod].supported}
          isStarting={start.isPending}
          startError={start.error?.message}
          onStart={() => start.mutate()}
          summary={<CartSummary totals={cartTotals(groups, activeMethod, parcelFeeAgorot)} />}
        />
      </Card>
    </div>
  );
}
