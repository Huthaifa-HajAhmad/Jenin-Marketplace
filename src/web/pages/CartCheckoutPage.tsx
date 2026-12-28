import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ShoppingBag } from 'lucide-react';
import { Link } from 'react-router-dom';
import { BuyerActivityCards } from '@web/components/cart/BuyerActivityCards';
import { CartCard } from '@web/components/cart/CartCard';
import { CheckoutHoldCard } from '@web/components/cart/CheckoutHoldCard';
import { useCartCheckout, type CartCheckoutState } from '@web/components/cart/use-cart-checkout';
import { Card, EmptyState, buttonClass } from '@web/components/ui';
import { PageLoading } from '@web/components/ui/PageLoading';
import { isAccountVerified } from '@web/lib/auth-api';
import { invalidateAfterOrderMutation } from '@web/lib/query-keys';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';

/** A live region that stays in the page, so new messages are announced. Some messages also take focus. */
function CheckoutStatus({ page: { notice, statusRef } }: { page: CartCheckoutState }) {
  return (
    <div ref={statusRef} role="status" tabIndex={-1} className={notice ? 'scroll-mt-24' : 'sr-only'}>
      {notice && (
        <div className="flex items-start gap-2 rounded-control bg-brand-soft px-3 py-2.5 text-subhead font-medium text-brand">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <span>{notice.text}</span>
        </div>
      )}
    </div>
  );
}

function ActiveHold({ page }: { page: CartCheckoutState }) {
  const qc = useQueryClient();
  const { session } = page;
  if (!session.activeSession) return null;
  return (
    <CheckoutHoldCard
      key={session.activeSession.checkoutSessionId}
      sessionId={session.activeSession.checkoutSessionId}
      expiresAt={session.activeSession.expiresAt}
      nowMs={session.nowMs}
      paymentNote={page.paymentNote}
      focusSubmit={session.focusSubmit}
      fulfillmentMethod={session.activeSession.fulfillmentMethod}
      defaultTown={page.user?.area ?? ''}
      onSubmitted={(res) => {
        session.endSession();
        page.setNotice({ text: `تم إرسال ${res.orders.length} طلب بنجاح. وصل كل بائع طلب مستقل.`, focus: true });
        void invalidateAfterOrderMutation(qc);
      }}
    />
  );
}

export function CartCheckoutPage() {
  const page = useCartCheckout();

  if (page.me.isLoading) return <PageLoading />;
  if (!isAccountVerified(page.user)) {
    return (
      <Card className="mx-auto max-w-lg">
        <EmptyState
          headingLevel={1}
          icon={ShoppingBag}
          title="سلة المشتريات"
          action={<Link to={SIGN_IN_AND_RETURN} className={buttonClass()}>سجّل الدخول للمتابعة</Link>}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <CheckoutStatus page={page} />
      <ActiveHold page={page} />
      <CartCard page={page} />
      <BuyerActivityCards page={page} />
    </div>
  );
}
