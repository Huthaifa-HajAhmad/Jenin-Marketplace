import { ShoppingBag } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cartTotals } from '@web/components/cart/cart-totals';
import { CartGroups } from '@web/components/cart/CartGroups';
import { CartSummary } from '@web/components/cart/CartSummary';
import { FulfillmentChooser, type FulfillmentMethod } from '@web/components/cart/FulfillmentChooser';
import type { CartCheckoutState } from '@web/components/cart/use-cart-checkout';
import { Card, EmptyState, PageTitle, buttonClass } from '@web/components/ui';
import { useShop } from '@web/lib/shop-api';

/** The cart: items per seller, then how to receive them, the total and the button that starts the hold. */
export function CartCard({ page }: { page: CartCheckoutState }) {
  const { groups, activeMethod, support, start, parcelFeeAgorot } = page;
  const { shop } = useShop();
  const isHeld = page.session.activeSession !== null;
  const hasActivity = page.orders.length > 0 || page.inspections.length > 0 || page.offers.length > 0;
  if (isHeld) {
    const heldSession = page.cart?.heldSession?.checkoutSessionId === page.session.activeSession?.checkoutSessionId
      ? page.cart?.heldSession
      : null;
    const heldGroups = heldSession?.groups ?? [];
    const heldMethod = ((heldSession?.fulfillmentMethod ?? page.session.activeSession?.fulfillmentMethod) as FulfillmentMethod | undefined) ?? activeMethod;
    return (
      <Card aria-labelledby="cart-title" className="space-y-5">
        <PageTitle id="cart-title" icon={ShoppingBag}>سلة المشتريات</PageTitle>
        {heldGroups.length > 0 && (
          <>
            <CartGroups groups={heldGroups} isHeld onRemoved={page.onItemRemoved} />
            <div className="border-t border-line pt-4">
              <CartSummary totals={cartTotals(heldGroups, heldMethod, heldSession?.parcelFeeAgorot ?? parcelFeeAgorot)} />
            </div>
          </>
        )}
      </Card>
    );
  }
  if (groups.length === 0) {
    return (
      <Card aria-labelledby="cart-title" className="space-y-5">
        <PageTitle id="cart-title" icon={ShoppingBag}>سلة المشتريات</PageTitle>
        <EmptyState
          icon={ShoppingBag}
          title="سلتك فارغة"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link to="/" className={buttonClass()}>تصفّح القطع</Link>
              {hasActivity && <Link to="/orders" className={buttonClass({ variant: 'secondary' })}>عرض طلباتي</Link>}
            </div>
          }
        />
      </Card>
    );
  }
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-6">
      <Card aria-labelledby="cart-title" className="space-y-5">
        <PageTitle id="cart-title" icon={ShoppingBag}>سلة المشتريات</PageTitle>
        <CartGroups groups={groups} isHeld={false} onRemoved={page.onItemRemoved} />
      </Card>
      <Card className="lg:sticky lg:top-24">
        <FulfillmentChooser
          value={activeMethod}
          onChange={page.setFulfillmentMethod}
          support={support}
          methods={page.visibleMethods}
          parcelFeeAgorot={parcelFeeAgorot}
          shopAddress={shop?.address ?? null}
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
