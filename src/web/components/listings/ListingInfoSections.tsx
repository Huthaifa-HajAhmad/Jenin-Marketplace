import { RotateCcw, Store, Truck } from 'lucide-react';
import { ReturnTerms } from '@web/components/ReturnTerms';
import { Card } from '@web/components/ui';
import type { ListingItemDto } from '@web/lib/api';
import { FULFILLMENT_LABELS_AR } from '@web/lib/formatters';

const ROW = 'flex items-start gap-group py-group first:pt-0 last:pb-0';
const ICON = 'mt-0.5 size-5 shrink-0 text-brand';

/** The seller's description, then pickup, delivery and return rows, each in its own card. */
export function ListingInfoSections({ item }: { item: ListingItemDto }) {
  return (
    <>
      <Card aria-labelledby="description-title" className="space-y-related">
        <h2 id="description-title" className="text-heading font-bold text-ink">وصف القطعة</h2>
        <p className="text-body text-ink whitespace-pre-line">{item.descriptionAr}</p>
      </Card>
      <Card aria-labelledby="delivery-title" className="space-y-group">
        <h2 id="delivery-title" className="text-heading font-bold text-ink">
          {item.listingType === 'donation' ? 'التسليم' : 'التسليم والإرجاع'}
        </h2>
        <ul className="list-none divide-y divide-line p-0 text-caption text-ink">
          {item.fulfillmentOptions.includes('shop_pickup') && (
            <li className={ROW}><Store className={ICON} aria-hidden="true" />{FULFILLMENT_LABELS_AR.shop_pickup}</li>
          )}
          {item.fulfillmentOptions.includes('courier_delivery') && (
            <li className={ROW}><Truck className={ICON} aria-hidden="true" />توصيل عبر شركة معتمدة على حساب المشتري</li>
          )}
          {item.listingType !== 'donation' && (
            <li className={ROW}><RotateCcw className={ICON} aria-hidden="true" /><ReturnTerms channel={item.sellerChannel} /></li>
          )}
        </ul>
      </Card>
    </>
  );
}
