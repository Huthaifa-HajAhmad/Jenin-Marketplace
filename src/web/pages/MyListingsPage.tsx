import { useEffect } from 'react';
import { Shirt } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { MerchantApplicationCard } from '@web/components/listings/mine/MerchantApplicationCard';
import {
  IncomingOffers,
  MyListingsHeader,
  MyListingsList,
  SellerInspections,
  SellerOrders,
} from '@web/components/listings/mine/MyListingsSections';
import { useSellerDashboard } from '@web/components/listings/mine/use-seller-dashboard';
import { buttonClass, Card, EmptyState } from '@web/components/ui';
import { isAccountVerified } from '@web/lib/auth-api';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';
import { useMe } from '@web/lib/use-shell';
import { scrollToDeepLink } from '@web/lib/use-scroll-position';

export function MyListingsPage() {
  const [searchParams] = useSearchParams();
  const { data: meData } = useMe();
  const user = meData?.user ?? null;
  const verified = isAccountVerified(user);
  const { listings, inspections, offers, orders } = useSellerDashboard(user?.id ?? null, verified);
  const applyMerchant = searchParams.get('applyMerchant') === '1';
  const orderId = searchParams.get('orderId');
  const offerId = searchParams.get('offerId');
  const listingId = searchParams.get('listingId');
  const inspectionId = searchParams.get('inspectionId');

  useEffect(() => {
    const targetId = orderId
      ? `seller-order-${orderId}`
      : offerId
        ? `seller-offer-${offerId}`
        : inspectionId
          ? `seller-inspection-${inspectionId}`
          : listingId
            ? `seller-listing-${listingId}`
            : applyMerchant
              ? 'merchant-application-title'
              : null;
    if (!targetId) return;
    scrollToDeepLink(document.getElementById(targetId));
  }, [applyMerchant, orderId, offerId, inspectionId, listingId, orders.data?.items.length, offers.data?.items.length, inspections.data?.items.length, listings.data?.items.length]);

  if (!user || !verified) {
    return (
      <Card className="mx-auto max-w-lg">
        <EmptyState
          headingLevel={1}
          icon={Shirt}
          title="سجّل الدخول لإدارة إعلاناتك"
          action={<Link to={SIGN_IN_AND_RETURN} className={buttonClass()}>سجّل الدخول للمتابعة</Link>}
        />
      </Card>
    );
  }

  const sellerHasPhone = Boolean(user.phoneVerified || (user.phoneMasked && user.phoneMasked !== 'غير مؤكد'));
  return (
    <div className="space-y-section">
      <MyListingsHeader />
      <SellerOrders orders={orders} highlightOrderId={orderId} sellerHasPhone={sellerHasPhone} mode="active" />
      <IncomingOffers offers={offers} userId={user.id} highlightOfferId={offerId} mode="active" />
      <SellerInspections inspections={inspections} highlightInspectionId={inspectionId} mode="active" />
      <MyListingsList listings={listings} highlightListingId={listingId} />
      <SellerOrders orders={orders} highlightOrderId={orderId} sellerHasPhone={sellerHasPhone} mode="history" />
      <IncomingOffers offers={offers} userId={user.id} highlightOfferId={offerId} mode="history" />
      <SellerInspections inspections={inspections} highlightInspectionId={inspectionId} mode="history" />
      {!user.isApprovedMerchant && <MerchantApplicationCard user={user} defaultOpen={applyMerchant} />}
    </div>
  );
}
