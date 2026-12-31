import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, ShoppingBag } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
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
  const isWarning = notice?.tone === 'warning';
  const Icon = isWarning ? AlertCircle : CheckCircle2;
  return (
    <div ref={statusRef} role="status" tabIndex={-1} className={notice ? 'scroll-mt-24' : 'sr-only'}>
      {notice && (
        <div
          className={`flex items-start gap-2 rounded-control px-3 py-2.5 text-subhead font-medium ${
            isWarning ? 'bg-accent-soft text-accent' : 'bg-brand-soft text-brand'
          }`}
        >
          <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <span>{notice.text}</span>
        </div>
      )}
    </div>
  );
}

function ActiveHold({ page }: { page: CartCheckoutState }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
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
      requirePhone={!page.user?.phoneMasked || page.user.phoneMasked === 'غير مؤكد'}
      onSubmitted={(res) => {
        session.endSession();
        void invalidateAfterOrderMutation(qc);
        const firstOrder = res.orders[0];
        const dest = res.orders.length === 1 && firstOrder
          ? `/orders?orderId=${encodeURIComponent(firstOrder.id)}`
          : `/orders?groupId=${encodeURIComponent(res.checkoutGroupId)}`;
        navigate(dest, {
          state: { checkoutNotice: `تم إرسال ${res.orders.length} طلب بنجاح. وصل كل بائع طلب مستقل.` },
        });
      }}
      onCancelled={(res) => {
        session.endSession();
        void invalidateAfterOrderMutation(qc);
        if (res.restoredInspectionIds.length > 0) {
          navigate(`/orders?inspectionId=${encodeURIComponent(res.restoredInspectionIds[0]!)}`, {
            state: { checkoutNotice: 'تم إلغاء الحجز المؤقت وإعادة الفحص لاختيار طريقة الاستلام.' },
          });
          return;
        }
        const message =
          res.status === 'expired'
            ? 'انتهت مهلة الحجز المؤقت مسبقاً. يمكنك تعديل طريقة الاستلام الآن.'
            : res.status === 'already_cancelled'
              ? 'أُلغي هذا الحجز المؤقت مسبقاً. يمكنك تعديل طريقة الاستلام الآن.'
              : 'تم إلغاء الحجز المؤقت. يمكنك تعديل طريقة الاستلام الآن.';
        page.setNotice({ text: message, tone: 'warning', focus: true });
      }}
      onAlreadySubmitted={() => {
        session.endSession();
        void invalidateAfterOrderMutation(qc);
        navigate('/orders', {
          state: { checkoutNotice: 'تم إرسال الطلبات بالفعل. راجع حالتها هنا في طلباتي.' },
        });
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
    <div className="space-y-cluster sm:space-y-section">
      <CheckoutStatus page={page} />
      <ActiveHold page={page} />
      <CartCard page={page} />
    </div>
  );
}
