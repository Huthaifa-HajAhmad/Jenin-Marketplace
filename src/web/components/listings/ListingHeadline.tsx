import { CONDITION_META } from '@domain/listings/rules';
import { computeDiscountPct } from '@domain/pricing/fees';
import { ChannelBadge, InspectedProductBadge, VerifiedMerchantBadge } from '@web/components/Badges';
import { Money } from '@web/components/ui';
import type { ListingItemDto, ListingVariantDto } from '@web/lib/api';
import { cn } from '@web/lib/cn';

/** The regular price shows only while the chosen size really costs less. */
function ListingPrice({ item, activeVariant }: { item: ListingItemDto; activeVariant: ListingVariantDto | undefined }) {
  if (item.listingType === 'donation') return <p className="text-heading font-bold text-donation">تبرع مجاني</p>;
  const priceAgorot = activeVariant?.variantPriceAgorot ?? item.priceAgorot;
  const regularAgorot = item.regularPriceAgorot !== null && item.regularPriceAgorot > priceAgorot ? item.regularPriceAgorot : null;
  const discountPct = regularAgorot === null ? 0 : computeDiscountPct(regularAgorot, priceAgorot);
  return (
    <p className="flex flex-wrap items-center gap-x-group gap-y-tight">
      <span className={cn('text-display font-bold text-ink', regularAgorot !== null && 'text-accent')}><Money agorot={priceAgorot} /></span>
      {regularAgorot !== null && <s className="text-body text-ink-muted"><Money agorot={regularAgorot} /></s>}
      {discountPct > 0 && (
        <span className="rounded-full bg-accent px-2.5 py-0.5 text-micro font-bold text-white">
          خصم <bdi dir="ltr" className="tabular-nums">{discountPct}%</bdi>
        </span>
      )}
    </p>
  );
}

/** Trust badges, title, price and one line with the chosen size, the condition and the colour. */
export function ListingHeadline({ item, activeVariant }: { item: ListingItemDto; activeVariant: ListingVariantDto | undefined }) {
  const hasMeasurements = Object.values(item.measurements).some((v) => typeof v === 'number' && v > 0);
  return (
    <div className="space-y-related">
      <div className="flex flex-wrap items-center gap-tight">
        <ChannelBadge channel={item.sellerChannel} listingType={item.listingType} serviceMode={item.serviceMode} />
        {item.seller.isVerifiedMerchant && <VerifiedMerchantBadge />}
        {(item.isInspected || activeVariant?.isInspected) && <InspectedProductBadge />}
      </div>
      <h1 id="listing-title" className="text-title font-bold tracking-tight text-balance text-ink">{item.titleAr}</h1>
      <ListingPrice item={item} activeVariant={activeVariant} />
      <p className="flex flex-wrap items-center gap-x-2 text-subhead text-ink-muted">
        <span>المقاس <bdi dir="ltr" className="font-semibold text-ink">{activeVariant?.sizeLabel ?? item.sizeLabel}</bdi></span>
        <span aria-hidden="true">·</span>
        <span>{CONDITION_META[item.condition]?.ar ?? item.condition}</span>
        <span aria-hidden="true">·</span>
        <span>{activeVariant?.colorAr ?? item.colorAr}</span>
        {hasMeasurements && (
          <a href="#measurements" className="ms-auto font-semibold text-ink underline underline-offset-4 lg:hidden">القياسات والحالة</a>
        )}
      </p>
    </div>
  );
}
