import { useState } from 'react';
import { Layers, PlusCircle, Shirt } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { SellerInspectionsSection } from '@web/components/listings/mine/SellerInspectionsSection';
import { isSoldOut, SellerListingRow } from '@web/components/listings/mine/SellerListingRow';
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
  const active = items.filter((it) => !isSoldOut(it) && it.moderationStatus !== 'archived' && it.moderationStatus !== 'rejected');
  const folded = items.filter((it) => isSoldOut(it) || it.moderationStatus === 'archived' || it.moderationStatus === 'rejected');
  const highlightedActive = highlightListingId ? active.find((it) => it.id === highlightListingId) : undefined;
  const shownActive = active.slice(0, limit);
  if (highlightedActive && !shownActive.some((it) => it.id === highlightedActive.id)) {
    shownActive.push(highlightedActive);
  }
  const hasMore = active.length > shownActive.length;
  const openFolded = active.length === 0 || Boolean(highlightListingId && folded.some((it) => it.id === highlightListingId));
  return (
    <section aria-labelledby="my-listings-list-title" className="space-y-group">
      <h2 id="my-listings-list-title" className="text-heading font-bold text-ink">
        قطعك المعروضة (<bdi dir="ltr" className="tabular-nums">{active.length}</bdi>)
      </h2>
      {shownActive.map((item) => <SellerListingRow key={item.id} listing={item} highlighted={item.id === highlightListingId} />)}
      {hasMore && (
        <Button variant="secondary" size="sm" onClick={() => setLimit((n) => n + 6)} fullWidthOnMobile>
          عرض المزيد
        </Button>
      )}
      {folded.length > 0 && (
        <Card>
          <Disclosure defaultOpen={openFolded} label={<>قطع مباعة أو مؤرشفة (<bdi dir="ltr" className="tabular-nums">{folded.length}</bdi>)</>}>
            <div className="space-y-group">
              {folded.map((item) => <SellerListingRow key={item.id} listing={item} highlighted={item.id === highlightListingId} />)}
            </div>
          </Disclosure>
        </Card>
      )}
    </section>
  );
}

function SectionRetry({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <Card className="space-y-group">
      <ErrorBanner message={error} />
      <Button size="sm" variant="secondary" onClick={onRetry}>إعادة المحاولة</Button>
    </Card>
  );
}

export function SellerInspections({
  inspections,
  highlightInspectionId,
  mode = 'all',
}: {
  inspections: SellerDashboard['inspections'];
  highlightInspectionId?: string | null;
  mode?: 'all' | 'active' | 'history';
}) {
  return (
    <>
      {mode !== 'history' && inspections.isError && <SectionRetry error={inspections.error.message} onRetry={() => void inspections.refetch()} />}
      <SellerInspectionsSection inspections={inspections.data?.items ?? []} highlightInspectionId={highlightInspectionId} mode={mode} />
    </>
  );
}

export function SellerOrders({
  orders,
  highlightOrderId,
  sellerHasPhone,
  mode = 'all',
}: {
  orders: SellerDashboard['orders'];
  highlightOrderId?: string | null;
  sellerHasPhone?: boolean;
  mode?: 'all' | 'active' | 'history';
}) {
  return (
    <>
      {mode !== 'history' && orders.isError && <SectionRetry error={orders.error.message} onRetry={() => void orders.refetch()} />}
      <SellerOrdersSection orders={orders.data?.items ?? []} highlightOrderId={highlightOrderId} sellerHasPhone={sellerHasPhone} mode={mode} />
    </>
  );
}

function isActiveOffer(offer: NonNullable<SellerDashboard['offers']['data']>['items'][number]): boolean {
  if (offer.consumedAt) return false;
  if (offer.status === 'pending' || offer.status === 'countered') return true;
  if (offer.status === 'accepted') {
    return !offer.acceptedCheckoutExpiresAt || Date.parse(offer.acceptedCheckoutExpiresAt) > Date.now();
  }
  return false;
}

/** Offers buyers made on this seller's listings. The same request also returns the user's own offers as a buyer. */
export function IncomingOffers({
  offers,
  userId,
  highlightOfferId,
  mode = 'all',
}: {
  offers: SellerDashboard['offers'];
  userId: string;
  highlightOfferId?: string | null;
  mode?: 'all' | 'active' | 'history';
}) {
  const [limit, setLimit] = useState(6);
  const incomingOffers = (offers.data?.items ?? []).filter((offer) => offer.sellerId === userId);
  const active = incomingOffers.filter(isActiveOffer);
  const history = incomingOffers.filter((offer) => !isActiveOffer(offer));
  const pickVisible = (rows: typeof incomingOffers) => {
    const head = rows.slice(0, limit);
    if (highlightOfferId && !head.some((offer) => offer.id === highlightOfferId)) {
      const target = rows.find((offer) => offer.id === highlightOfferId);
      if (target) return [...head, target];
    }
    return head;
  };
  if (mode === 'history') {
    if (history.length === 0) return null;
    const shownHistory = pickVisible(history);
    return (
      <Card>
        <Disclosure
          defaultOpen={Boolean(highlightOfferId && history.some((offer) => offer.id === highlightOfferId))}
          label={<>عروض سابقة (<bdi dir="ltr" className="tabular-nums">{history.length}</bdi>)</>}
        >
          <div className="space-y-related">
            {shownHistory.map((offer) => <SellerOffer key={offer.id} offer={offer} highlighted={offer.id === highlightOfferId} />)}
            {history.length > shownHistory.length && (
              <Button variant="secondary" size="sm" onClick={() => setLimit((n) => n + 6)} fullWidthOnMobile>
                عرض المزيد
              </Button>
            )}
          </div>
        </Disclosure>
      </Card>
    );
  }
  const shown = mode === 'active' ? active : incomingOffers;
  return (
    <>
      {offers.isError && <SectionRetry error={offers.error.message} onRetry={() => void offers.refetch()} />}
      {shown.length > 0 && (
        <Card aria-labelledby="seller-offers-title" className="space-y-group">
          <h2 id="seller-offers-title" className="text-heading font-bold text-ink">عروض المشترين الواردة</h2>
          <div className="space-y-related">
            {shown.map((offer) => <SellerOffer key={offer.id} offer={offer} highlighted={offer.id === highlightOfferId} />)}
          </div>
        </Card>
      )}
    </>
  );
}
