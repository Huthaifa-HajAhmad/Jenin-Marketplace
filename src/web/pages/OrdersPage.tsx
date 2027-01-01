import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Package } from 'lucide-react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { InspectionsCard, isCurrentInspection } from '@web/components/cart/InspectionsCard';
import { OffersCard } from '@web/components/cart/OffersCard';
import { OrdersCard } from '@web/components/cart/OrdersCard';
import { useCartData } from '@web/components/cart/use-cart-data';
import { useCheckoutNotice } from '@web/components/cart/use-checkout-notice';
import { useDecisionDeadlines } from '@web/components/cart/use-decision-deadlines';
import { Button, Card, Disclosure, EmptyState, PageTitle, buttonClass } from '@web/components/ui';
import { PageLoading } from '@web/components/ui/PageLoading';
import { registerCheckoutHold } from '@web/lib/checkout-hold';
import { queryKeys } from '@web/lib/query-keys';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';
import { useAccount } from '@web/lib/use-account';
import { scrollToDeepLink } from '@web/lib/use-scroll-position';

const DEFAULT_PARCEL_FEE_AGOROT = 2000;

function OrdersStatusBanner({
  notice,
  statusRef,
}: {
  notice: { text: string; tone?: 'success' | 'warning'; action?: 'cart' } | null;
  statusRef: React.RefObject<HTMLDivElement | null>;
}) {
  const isWarning = notice?.tone === 'warning';
  const Icon = isWarning ? AlertCircle : CheckCircle2;
  return (
    <div ref={statusRef} role="status" tabIndex={-1} className={notice ? 'scroll-mt-24' : 'sr-only'}>
      {notice && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-control px-3 py-2.5 text-subhead font-medium ${
            isWarning ? 'bg-accent-soft text-accent' : 'bg-brand-soft text-brand'
          }`}
        >
          <span className="flex items-start gap-2">
            <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <span>{notice.text}</span>
          </span>
          {notice.action === 'cart' && (
            <Link to="/cart" className={buttonClass({ variant: 'secondary', size: 'sm' })}>
              عرض السلة
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

/** Dedicated buyer hub: inspections, price offers, active orders, and order history. */
export function OrdersPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { me, user, userId, verified } = useAccount();
  const data = useCartData(userId, verified, { includeCart: false });
  const { notice, setNotice, statusRef } = useCheckoutNotice();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const initialNoticeApplied = useRef(false);
  const expiredOfferIdsRef = useRef<Set<string>>(new Set());

  const { inspections, hasDecisionTimer } = useDecisionDeadlines(data.rawInspections, nowMs, userId);
  const hasOfferTimer = data.offers.some((offer) => {
    if (offer.consumedAt) return false;
    if (offer.status === 'accepted' && offer.acceptedCheckoutExpiresAt) {
      return Date.parse(offer.acceptedCheckoutExpiresAt) > nowMs;
    }
    if (offer.status === 'countered' && offer.turn === 'buyer' && offer.expiresAt) {
      return Date.parse(offer.expiresAt) > nowMs;
    }
    return false;
  });

  useEffect(() => {
    if (!hasDecisionTimer && !hasOfferTimer) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasDecisionTimer, hasOfferTimer]);

  useEffect(() => {
    const newlyExpired = data.offers.filter((offer) => {
      if (offer.consumedAt || expiredOfferIdsRef.current.has(offer.id)) return false;
      if (offer.status === 'accepted' && offer.acceptedCheckoutExpiresAt) {
        return Date.parse(offer.acceptedCheckoutExpiresAt) <= nowMs;
      }
      if (offer.status === 'countered' && offer.turn === 'buyer' && offer.expiresAt) {
        return Date.parse(offer.expiresAt) <= nowMs;
      }
      return false;
    });
    if (newlyExpired.length === 0) return;
    newlyExpired.forEach((offer) => expiredOfferIdsRef.current.add(offer.id));
    void qc.invalidateQueries({ queryKey: queryKeys.myOffers(userId) });
    void qc.invalidateQueries({ queryKey: queryKeys.navCounts(userId) });
  }, [data.offers, nowMs, qc, userId]);

  useEffect(() => {
    if (initialNoticeApplied.current) return;
    const incoming = (location.state as { checkoutNotice?: string } | null)?.checkoutNotice;
    if (incoming) {
      initialNoticeApplied.current = true;
      setNotice({ text: incoming, focus: true });
    }
  }, [location.state, setNotice]);

  useEffect(() => {
    const orderId = searchParams.get('orderId');
    const inspectionId = searchParams.get('inspectionId');
    const offerId = searchParams.get('offerId');
    const groupId = searchParams.get('groupId');
    const domId = orderId ?? inspectionId ?? offerId
      ? `buyer-item-${orderId ?? inspectionId ?? offerId}`
      : groupId
        ? `buyer-group-${groupId}`
        : null;
    if (!domId) return;
    scrollToDeepLink(document.getElementById(domId));
  }, [searchParams, data.orders.length, inspections.length, data.offers.length, data.inspectionsQuery.isLoading, data.offersQuery.isLoading]);

  if (me.isLoading) return <PageLoading />;
  if (!user || !verified) {
    return (
      <Card className="mx-auto max-w-lg">
        <EmptyState
          headingLevel={1}
          icon={Package}
          title="طلباتي"
          action={<Link to={SIGN_IN_AND_RETURN} className={buttonClass()}>سجّل الدخول للمتابعة</Link>}
        />
      </Card>
    );
  }

  const hasError = data.ordersQuery.isError || data.inspectionsQuery.isError || data.offersQuery.isError;
  const errorMessage =
    data.ordersQuery.error?.message ??
    data.inspectionsQuery.error?.message ??
    data.offersQuery.error?.message;
  const retryAll = () => {
    void data.ordersQuery.refetch();
    void data.inspectionsQuery.refetch();
    void data.offersQuery.refetch();
  };
  const isEmpty = !hasError && inspections.length === 0 && data.offers.length === 0 && data.orders.length === 0;
  const isLoading = data.ordersQuery.isLoading || data.inspectionsQuery.isLoading || data.offersQuery.isLoading;
  const parcelFeeAgorot = data.ordersQuery.data?.defaultParcelDeliveryFeeAgorot ?? DEFAULT_PARCEL_FEE_AGOROT;
  const foldHistory = data.orders.every((order) => ['completed', 'cancelled'].includes(order.status)) &&
    (inspections.some(isCurrentInspection) ||
      data.offers.some((offer) => {
        const deadline = offer.status === 'accepted' ? offer.acceptedCheckoutExpiresAt : offer.expiresAt;
        return !offer.consumedAt && ['pending', 'countered', 'accepted'].includes(offer.status) &&
          (!deadline || Date.parse(deadline) > nowMs);
      }));
  const orders = (
    <OrdersCard
      orders={data.orders}
      userId={userId}
      defaultParcelFeeAgorot={parcelFeeAgorot}
      highlightOrderId={searchParams.get('orderId')}
      highlightGroupId={searchParams.get('groupId')}
      onCancelled={() => setNotice({ text: 'أُلغي الطلب. يمكنك متابعة بقية طلباتك من هنا.', tone: 'warning', focus: true })}
      onChoiceSaved={() => setNotice({ text: 'تم تحديث قرار التجميع.', focus: true })}
    />
  );
  const restriction = data.ordersQuery.data?.buyerFulfillmentRestriction;

  return (
    <div className="space-y-cluster sm:space-y-section">
      <PageTitle icon={Package}>طلباتي</PageTitle>
      <OrdersStatusBanner notice={notice} statusRef={statusRef} />

      {hasError && (
        <Card className="space-y-group">
          <ErrorBanner message={errorMessage ?? 'تعذّر تحميل بيانات طلباتك.'} />
          <Button variant="secondary" onClick={retryAll}>إعادة المحاولة</Button>
        </Card>
      )}

      {isLoading && <PageLoading />}

      {!isLoading && isEmpty && (
        <Card className="flex flex-wrap items-center justify-between gap-group">
          <h2 className="text-heading font-semibold text-ink">لا توجد طلبات أو عروض حالياً</h2>
          <Link to="/" className={buttonClass({ size: 'sm' })}>تصفّح القطع</Link>
        </Card>
      )}

      {inspections.length > 0 && (
        <InspectionsCard
          inspections={inspections}
          nowMs={nowMs}
          userId={userId}
          buyerRestriction={restriction}
          highlightId={searchParams.get('inspectionId')}
          onProceed={(hold) => {
            registerCheckoutHold(hold);
            navigate('/cart');
          }}
          onDeclined={() => setNotice({ text: 'تم إلغاء طلب الفحص وتحرير القطعة.', focus: true })}
        />
      )}

      {data.offers.length > 0 && (
        <OffersCard
          offers={data.offers}
          userId={userId}
          nowMs={nowMs}
          highlightId={searchParams.get('offerId')}
          onAddedToCart={() => setNotice({ text: 'تمت إضافة العرض المقبول إلى السلة.', action: 'cart', focus: true })}
        />
      )}

      {!isLoading && data.orders.length > 0 && (
        <Card className="space-y-group">
          {foldHistory ? (
            <Disclosure label={<>الطلبات السابقة (<bdi dir="ltr" className="tabular-nums">{data.orders.length}</bdi>)</>} defaultOpen={Boolean(searchParams.get('orderId') || searchParams.get('groupId'))}>
              {orders}
            </Disclosure>
          ) : orders}
        </Card>
      )}
    </div>
  );
}
