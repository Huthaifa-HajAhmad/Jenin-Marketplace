import { EyeOff } from 'lucide-react';
import { SellerPrivateReview } from '@web/components/reviews/PrivateBuyerRecord';
import { Badge, Card } from '@web/components/ui';
import type { MyReviewOrderDto } from '@web/lib/review-api';

/** The seller's own internal buyer-reliability note for the open order. */
export function PrivateBuyerAndModerationSection({ activeOrder }: { activeOrder: MyReviewOrderDto | null }) {
  const sellerOwnReview = activeOrder?.roleInOrder === 'seller' ? activeOrder.myReview : null;
  if (!activeOrder || !sellerOwnReview) return null;
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <EyeOff className="size-5 shrink-0 text-brand" aria-hidden="true" />
          <h2 className="text-heading font-bold text-ink">سجل التزام المشتري</h2>
        </div>
        <Badge tone="neutral">داخلي</Badge>
      </div>
      <SellerPrivateReview buyerAlias={activeOrder.buyerAlias} review={sellerOwnReview} />
    </Card>
  );
}
