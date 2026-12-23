import { Shirt } from 'lucide-react';
import { Link } from 'react-router-dom';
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
import { useMe } from '@web/lib/use-shell';

export function MyListingsPage() {
  const { data: meData } = useMe();
  const user = meData?.user ?? null;
  const { listings, inspections, offers, orders } = useSellerDashboard(user?.id ?? null, Boolean(user?.phoneVerified));

  if (!user?.phoneVerified) {
    return (
      <Card className="mx-auto max-w-lg">
        <EmptyState
          headingLevel={1}
          icon={Shirt}
          title="سجّل الدخول لإدارة إعلاناتك"
          action={<Link to="/auth" className={buttonClass()}>دخول وتوثيق الهاتف</Link>}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <MyListingsHeader />
      <MyListingsList listings={listings} />

      {!user.isApprovedMerchant && <MerchantApplicationCard user={user} />}

      <SellerInspections inspections={inspections} />
      <IncomingOffers offers={offers} userId={user.id} />
      <SellerOrders orders={orders} />
    </div>
  );
}
