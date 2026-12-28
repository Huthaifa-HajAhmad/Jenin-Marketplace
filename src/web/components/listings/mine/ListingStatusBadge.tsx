import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import { Badge } from '@web/components/ui';
import type { SellerOwnListingDto } from '@web/lib/api';
import { ARCHIVE_REASON_LABELS_AR, labelOrFallback } from '@web/lib/formatters';

const NON_DONATED_ARCHIVE_REASONS = new Set(['seller_withdrawn', 'admin_report', 'admin_moderation', 'member_removed']);

/** Moderation status in words. An archived listing says who stopped it and why. */
export function ListingStatusBadge({ listing, isSoldOut }: { listing: SellerOwnListingDto; isSoldOut: boolean }) {
  const variants = listing.variants ?? [];
  const donatedOut =
    listing.listingType === 'donation' &&
    variants.length > 0 &&
    variants.every((v) => v.physicalStock === 0) &&
    !NON_DONATED_ARCHIVE_REASONS.has(listing.archiveReason ?? '');
  switch (listing.moderationStatus) {
    case 'active':
      if (isSoldOut) return <Badge tone="neutral" icon={CheckCircle2}>{listing.listingType === 'donation' ? 'تم التبرع بها' : 'بيعت'}</Badge>;
      return <Badge tone="brand" icon={CheckCircle2}>منشور</Badge>;
    case 'pending_review':
      return <Badge tone="accent" icon={Clock}>بانتظار المراجعة</Badge>;
    case 'rejected':
      return <Badge tone="danger" icon={XCircle}>مرفوض</Badge>;
    default:
      if (donatedOut) return <Badge tone="neutral" icon={CheckCircle2}>تم التبرع بها</Badge>;
      return <Badge tone="neutral" icon={XCircle}>{labelOrFallback(ARCHIVE_REASON_LABELS_AR, listing.archiveReason ?? 'expired')}</Badge>;
  }
}
