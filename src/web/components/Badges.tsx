import { CheckCircle2, HeartHandshake, ShieldCheck, Sparkles, Store, User } from 'lucide-react';
import type { ListingType, SellerChannel, ServiceMode } from '@domain/pricing/fees';
import { Badge } from '@web/components/ui/Badge';

export { Badge, type BadgeTone } from '@web/components/ui/Badge';

export function VerifiedMerchantBadge() {
  return <Badge tone="brand" icon={ShieldCheck}>بائع موثّق</Badge>;
}

export function InspectedProductBadge() {
  return <Badge tone="info" icon={CheckCircle2}>منتج مفحوص</Badge>;
}

export function DonationBadge() {
  return <Badge tone="donation" icon={HeartHandshake}>للتبرع</Badge>;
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
  if (listingType === 'donation') return <DonationBadge />;
  if (channel === 'merchant') return <Badge tone="accent" icon={Store}>عرض محل</Badge>;
  if (serviceMode === 'managed') return <Badge tone="brand" icon={Sparkles}>خلّيها علينا</Badge>;
  return <Badge tone="neutral" icon={User}>إعلان شخصي</Badge>;
}
