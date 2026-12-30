import { useState } from 'react';
import { Layers, PlusCircle, Shirt } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { SellerInspectionsSection } from '@web/components/listings/mine/SellerInspectionsSection';
import { SellerListingRow } from '@web/components/listings/mine/SellerListingRow';
import { SellerOrdersSection } from '@web/components/listings/mine/SellerOrdersSection';
import type { SellerDashboard } from '@web/components/listings/mine/use-seller-dashboard';
import { SellerOffer } from '@web/components/SellerOffer';
import { Button, buttonClass, Card, Disclosure, EmptyState, PageTitle } from '@web/components/ui';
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

/** The seller's listings, capped at 6 open items with archived/rejected folded cleanly below. */
export function MyListingsList({
  listings,
  highlightListingId,
}: {
  listings: SellerDashboard['listings'];
  highlightListingId?: string | null;
}) {
  const [limit, setLimit] = useState(6);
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
  const active = items.filter((it) => it.moderationStatus !== 'archived' && it.moderationStatus !== 'rejected');
  const folded = items.filter((it) => it.moderationStatus === 'archived' || it.moderationStatus === 'rejected');
  const highlightedActive = highlightListingId ? active.find((it) => it.id === highlightListingId) : undefined;
  const shownActive = active.slice(0, limit);
  if (highlightedActive && !shownActive.some((it) => it.id === highlightedActive.id)) {
    shownActive.push(highlightedActive);
  }
  const primary = active.length > 0 ? shownActive : items.slice(0, limit);
  const hasMore = active.length > 0 ? active.length > shownActive.length : items.length > primary.length;
  const openFolded = Boolean(highlightListingId && folded.some((it) => it.id === highlightListingId));
  return (
    <div className="space-y-3">
      {primary.map((item) => <SellerListingRow key={item.id} listing={item} highlighted={item.id === highlightListingId} />)}
      {hasMore && (
        <Button variant="secondary" size="sm" onClick={() => setLimit((n) => n + 6)} fullWidthOnMobile>
          عرض المزيد
        </Button>
      )}
      {active.length > 0 && folded.length > 0 && (
        <Card>
          <Disclosure defaultOpen={openFolded} label={<>إعلانات مؤرشفة أو مرفوضة (<bdi dir="ltr" className="tabular-nums">{folded.length}</bdi>)</>}>
            <div className="space-y-3 pt-2">
              {folded.map((item) => <SellerListingRow key={item.id} listing={item} highlighted={item.id === highlightListingId} />)}
            </div>
          </Disclosure>
        </Card>
      )}
    </div>
  );
}

function SectionRetry({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <Card className="space-y-3">
      <ErrorBanner message={error} />
      <Button size="sm" variant="secondary" onClick={onRetry}>إعادة المحاولة</Button>
    </Card>
  );
}

export function SellerInspections({
  inspections,
  highlightInspectionId,
}: {
  inspections: SellerDashboard['inspections'];
  highlightInspectionId?: string | null;
}) {
  return (
    <>
      {inspections.isError && <SectionRetry error={inspections.error.message} onRetry={() => void inspections.refetch()} />}
      <SellerInspectionsSection inspections={inspections.data?.items ?? []} highlightInspectionId={highlightInspectionId} />
    </>
  );
}

export function SellerOrders({
  orders,
  highlightOrderId,
  sellerHasPhone,
}: {
  orders: SellerDashboard['orders'];
  highlightOrderId?: string | null;
  sellerHasPhone?: boolean;
}) {
  return (
    <>
      {orders.isError && <SectionRetry error={orders.error.message} onRetry={() => void orders.refetch()} />}
      <SellerOrdersSection orders={orders.data?.items ?? []} highlightOrderId={highlightOrderId} sellerHasPhone={sellerHasPhone} />
    </>
  );
}

/** Offers buyers made on this seller's listings. The same request also returns the user's own offers as a buyer. */
export function IncomingOffers({ offers, userId, highlightOfferId }: { offers: SellerDashboard['offers']; userId: string; highlightOfferId?: string | null }) {
  const incomingOffers = (offers.data?.items ?? []).filter((offer) => offer.sellerId === userId);
  return (
    <>
      {offers.isError && <SectionRetry error={offers.error.message} onRetry={() => void offers.refetch()} />}
      {incomingOffers.length > 0 && (
        <Card aria-labelledby="seller-offers-title" className="space-y-3">
          <h2 id="seller-offers-title" className="text-heading font-bold text-ink">عروض المشترين الواردة</h2>
          <div className="space-y-2">
            {incomingOffers.map((offer) => <SellerOffer key={offer.id} offer={offer} highlighted={offer.id === highlightOfferId} />)}
          </div>
        </Card>
      )}
    </>
  );
}
