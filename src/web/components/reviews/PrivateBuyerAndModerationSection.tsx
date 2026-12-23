import { EyeOff } from 'lucide-react';
import type { ReviewChallengeDecision } from '@domain/reviews/rules';
import { PrivateBuyerRecord, SellerPrivateReview } from '@web/components/reviews/PrivateBuyerRecord';
import { ReviewChallengeQueue } from '@web/components/reviews/ReviewChallengeQueue';
import { Badge, Card, Field, Input } from '@web/components/ui';
import type {
  AdminReviewChallengeDto,
  MyReviewOrderDto,
  PrivateBuyerFeedbackResponse,
} from '@web/lib/review-api';

interface PrivateBuyerAndModerationSectionProps {
  activeOrder: MyReviewOrderDto | null;
  isStaff: boolean;
  lookupBuyerId: string;
  onLookupBuyerIdChange: (value: string) => void;
  privateBuyerData: PrivateBuyerFeedbackResponse | undefined;
  adminChallenges: AdminReviewChallengeDto[] | undefined;
  resolutionNotes: Record<string, string>;
  onResolutionNoteChange: (challengeId: string, note: string) => void;
  isResolvingChallenge: boolean;
  onResolveChallenge: (challengeId: string, decision: ReviewChallengeDecision) => void;
}

/** Staff tools: look up any buyer's private record and decide review challenges. */
function StaffTools({ activeOrder, lookupBuyerId, onLookupBuyerIdChange, privateBuyerData, adminChallenges, ...queue }: PrivateBuyerAndModerationSectionProps) {
  return (
    <div className="space-y-5 border-t border-line pt-4">
      <div className="max-w-sm">
        <Field label="بحث بمعرّف المشتري (للإدارة)">
          {(control) => (
            <Input
              {...control}
              type="text"
              dir="ltr"
              value={lookupBuyerId}
              onChange={(e) => onLookupBuyerIdChange(e.target.value)}
              placeholder={activeOrder?.buyerId ?? 'usr_...'}
            />
          )}
        </Field>
      </div>
      {privateBuyerData && <PrivateBuyerRecord data={privateBuyerData} />}
      <ReviewChallengeQueue challenges={adminChallenges} {...queue} />
    </div>
  );
}

/** The private buyer-reliability card: a seller's own private rating, and staff tools. */
export function PrivateBuyerAndModerationSection(props: PrivateBuyerAndModerationSectionProps) {
  const { activeOrder, isStaff } = props;
  const sellerOwnReview = activeOrder?.roleInOrder === 'seller' ? activeOrder.myReview : null;
  if (!isStaff && !sellerOwnReview) return null;
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <EyeOff className="size-5 shrink-0 text-brand" aria-hidden="true" />
          <h2 className="m-0 text-heading font-bold text-ink">سجل التزام المشتري</h2>
        </div>
        <Badge tone="neutral">داخلي</Badge>
      </div>
      {activeOrder && sellerOwnReview && <SellerPrivateReview buyerAlias={activeOrder.buyerAlias} review={sellerOwnReview} />}
      {isStaff && <StaffTools {...props} />}
    </Card>
  );
}
