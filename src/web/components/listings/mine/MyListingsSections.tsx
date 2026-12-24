import { Layers, PlusCircle, Shirt } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { SellerInspectionsSection } from '@web/components/listings/mine/SellerInspectionsSection';
import { SellerListingRow } from '@web/components/listings/mine/SellerListingRow';
import { SellerOrdersSection } from '@web/components/listings/mine/SellerOrdersSection';
import type { SellerDashboard } from '@web/components/listings/mine/use-seller-dashboard';
import { SellerOffer } from '@web/components/SellerOffer';
import { Button, buttonClass, Card, EmptyState, PageTitle } from '@web/components/ui';
import { PageLoading } from '@web/components/ui/PageLoading';

export function MyListingsHeader() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <PageTitle icon={Layers}>إعلاناتي</PageTitle>
      <div className="flex flex-wrap gap-2">
        <Link to="/statement" className={buttonClass({ variant: 'secondary' })}>كشف الحساب</Link>
        <Link to="/sell" className={buttonClass({ className: 'ps-4 pe-3.5' })}>
          <PlusCircle className="size-4" aria-hidden="true" />
          قطعة جديدة
        </Link>
      </div>
    </div>
  );
}

/** The seller's listings, or a loading line, a retry card, or a first-listing prompt. */
export function MyListingsList({ listings }: { listings: SellerDashboard['listings'] }) {
  const items = listings.data?.items ?? [];
  if (listings.isLoading) return <PageLoading />;
  if (listings.isError) {
    return (
      <Card className="space-y-3">
        <ErrorBanner message={listings.error.message} />
        <Button variant="secondary" onClick={() => void listings.refetch()} fullWidthOnMobile>
          إعادة المحاولة
        </Button>
      </Card>
    );
  }
  if (items.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={Shirt}
          title="ابدأ ببيع أول قطعة"
          action={<Link to="/sell" className={buttonClass()}>أضف قطعة</Link>}
        />
      </Card>
    );
  }
  return (
    <div className="space-y-3">
      {items.map((item) => <SellerListingRow key={item.id} listing={item} />)}
    </div>
  );
}

export function SellerInspections({ inspections }: { inspections: SellerDashboard['inspections'] }) {
  return (
    <>
      <ErrorBanner message={inspections.isError ? inspections.error.message : undefined} />
      <SellerInspectionsSection inspections={inspections.data?.items ?? []} />
    </>
  );
}

export function SellerOrders({ orders }: { orders: SellerDashboard['orders'] }) {
  return (
    <>
      <ErrorBanner message={orders.isError ? orders.error.message : undefined} />
      <SellerOrdersSection orders={orders.data?.items ?? []} />
    </>
  );
}

/** Offers buyers made on this seller's listings. The same request also returns the user's own offers as a buyer. */
export function IncomingOffers({ offers, userId }: { offers: SellerDashboard['offers']; userId: string }) {
  const incomingOffers = (offers.data?.items ?? []).filter((offer) => offer.sellerId === userId);
  return (
    <>
      <ErrorBanner message={offers.isError ? offers.error.message : undefined} />
      {incomingOffers.length > 0 && (
        <Card aria-labelledby="seller-offers-title" className="space-y-3">
          <h2 id="seller-offers-title" className="text-heading font-bold text-ink">عروض المشترين الواردة</h2>
          <div className="space-y-2">
            {incomingOffers.map((offer) => <SellerOffer key={offer.id} offer={offer} />)}
          </div>
        </Card>
      )}
    </>
  );
}
