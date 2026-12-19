import { CheckCircle2, HeartHandshake, ShieldCheck, Sparkles, Store, User } from 'lucide-react';
import { formatShekels } from '@shared/arabic/normalize';
import type { ListingType, SellerChannel, ServiceMode } from '@domain/pricing/fees';

export function Money({
  agorot,
  alwaysDecimals = false,
  className = '',
}: {
  agorot: number;
  alwaysDecimals?: boolean;
  className?: string;
}) {
  return (
    <bdi dir="ltr" className={`inline-block tabular-nums ${className}`}>
      {formatShekels(agorot, { alwaysDecimals })}
    </bdi>
  );
}

export function VerifiedMerchantBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#295b42]/30 bg-[#eaf3ee] px-2.5 py-0.5 text-xs font-medium text-[#295b42]">
      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
      <span>بائع موثّق</span>
    </span>
  );
}

export function InspectedProductBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#1d5b79]/30 bg-[#e7f2f7] px-2.5 py-0.5 text-xs font-medium text-[#1d5b79]">
      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
      <span>منتج مفحوص</span>
    </span>
  );
}

export function ChannelBadge({
  channel,
  listingType,
  serviceMode,
}: {
  channel: SellerChannel;
  listingType: ListingType;
  serviceMode: ServiceMode;
}) {
  if (listingType === 'donation') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#6b4e71]/30 bg-[#f4eef6] px-2.5 py-0.5 text-xs font-medium text-[#6b4e71]">
        <HeartHandshake className="h-3.5 w-3.5" aria-hidden="true" />
        <span>للتبرع</span>
      </span>
    );
  }
  if (channel === 'merchant') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#b4532e]/30 bg-[#fceee8] px-2.5 py-0.5 text-xs font-medium text-(--accent-terracotta)">
        <Store className="h-3.5 w-3.5" aria-hidden="true" />
        <span>عرض محل</span>
      </span>
    );
  }
  if (serviceMode === 'managed') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#295b42]/30 bg-[#eaf3ee] px-2.5 py-0.5 text-xs font-medium text-[#295b42]">
        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
        <span>خلّيها علينا</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#c9c1b0] bg-[#f2ede3] px-2.5 py-0.5 text-xs font-medium text-[#4c5750]">
      <User className="h-3.5 w-3.5" aria-hidden="true" />
      <span>إعلان شخصي</span>
    </span>
  );
}
