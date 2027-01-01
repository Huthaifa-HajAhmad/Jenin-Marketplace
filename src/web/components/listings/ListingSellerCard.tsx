import { MapPin } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ReportListingForm } from '@web/components/listings/ReportListingForm';
import { Card } from '@web/components/ui';
import { AvatarInitial } from '@web/components/ui/shell/AccountMenu';
import type { ListingItemDto } from '@web/lib/api';

/** Who sells the item, on one line. Only a shop name links to that shop's other deals. */
export function ListingSellerCard({ item, canReport }: { item: ListingItemDto; canReport: boolean }) {
  const { seller } = item;
  const isShop = item.sellerChannel === 'merchant';

  return (
    <Card aria-label="البائع" className="space-y-group">
      <div className="flex items-center gap-3">
        <AvatarInitial name={seller.displayName} />
        <div className="min-w-0 flex-1">
          {isShop ? (
            <Link to={`/?seller=${encodeURIComponent(seller.id)}`} className="text-subhead font-bold text-ink underline-offset-4 hover:underline">
              {seller.displayName}
            </Link>
          ) : (
            <p className="text-subhead font-bold text-ink">{seller.displayName}</p>
          )}
          <p className="flex flex-wrap items-center gap-x-2 text-caption text-ink-muted">
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" aria-hidden="true" />
              {seller.area}
            </span>
            <span aria-hidden="true">·</span>
            <span>مبيعات مكتملة <bdi dir="ltr" className="font-semibold text-ink tabular-nums">{seller.completedSalesCount}</bdi></span>
            <span aria-hidden="true">·</span>
            <span>إعلانات نشطة <bdi dir="ltr" className="font-semibold text-ink tabular-nums">{seller.activeListingsCount}</bdi></span>
          </p>
        </div>
      </div>
      {canReport && <ReportListingForm listingId={item.id} />}
    </Card>
  );
}
