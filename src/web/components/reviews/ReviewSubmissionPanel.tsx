import { BuyerReviewFields, SellerReviewFields } from '@web/components/reviews/ReviewFormFields';
import { SellerReviewResponse } from '@web/components/reviews/SellerReviewResponse';
import type { ReviewFormChange, ReviewFormState } from '@web/components/reviews/use-review-actions';
import { Button } from '@web/components/ui';
import { formatPalestineDateTime } from '@web/lib/formatters';
import type { MyReviewOrderDto } from '@web/lib/review-api';

interface ReviewSubmissionPanelProps {
  activeOrder: MyReviewOrderDto;
  form: ReviewFormState;
  onFormChange: ReviewFormChange;
  isSubmittingReview: boolean;
  onSubmitReview: () => void;
  isSubmittingReply: boolean;
  onSubmitReply: (reviewId: string) => void;
  isSubmittingChallenge: boolean;
  onSubmitChallenge: (reviewId: string) => void;
}

function SevenDays() {
  return (
    <bdi dir="ltr" className="tabular-nums">
      7
    </bdi>
  );
}

/** The user's own review: the form while it is allowed, otherwise what was sent or that time ran out. */
function MyReview({ activeOrder, form, onFormChange, isSubmittingReview, onSubmitReview }: ReviewSubmissionPanelProps) {
  const ratingsComplete = activeOrder.roleInOrder === 'buyer'
    ? form.overallRating >= 1 &&
      form.accuracyRating >= 1 &&
      form.conditionRating >= 1 &&
      form.communicationRating >= 1 &&
      form.preparationRating >= 1
    : form.overallRating >= 1;
  if (activeOrder.canSubmitReview) {
    return (
      <div className="space-y-4">
        {activeOrder.roleInOrder === 'buyer' ? (
          <BuyerReviewFields form={form} onFormChange={onFormChange} />
        ) : (
          <SellerReviewFields form={form} onFormChange={onFormChange} />
        )}
        <Button type="button" disabled={isSubmittingReview || !ratingsComplete} onClick={onSubmitReview} fullWidthOnMobile>
          {isSubmittingReview ? 'جارٍ الإرسال...' : 'إرسال التقييم'}
        </Button>
      </div>
    );
  }
  if (!activeOrder.myReview) {
    return (
      <p className="text-caption text-ink-muted">
        انتهت مهلة التقييم (<SevenDays /> أيام من التسليم) لهذا الطلب.
      </p>
    );
  }
  return (
    <div className="space-y-1 rounded-tile bg-sunken p-3.5 text-caption text-ink">
      <div className="font-semibold text-brand">
        تم إرسال تقييمك (
        <bdi dir="ltr" className="tabular-nums">
          {activeOrder.myReview.overallRating} / 5
        </bdi>
        )
      </div>
      {!activeOrder.revealState.isRevealed && (
        <p className="text-ink-muted">
          تقييمك محفوظ بانتظار تقييم الطرف الآخر أو انتهاء مهلة <SevenDays /> أيام.
        </p>
      )}
    </div>
  );
}

/** The open order: the user's own review and, for sellers, the buyer's review to reply to or challenge. */
export function ReviewSubmissionPanel(props: ReviewSubmissionPanelProps) {
  const { activeOrder } = props;
  const pubRev = activeOrder.publicSellerReview;
  return (
    <div className="space-y-4 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-subhead font-bold text-ink">الطلب المحدد: {activeOrder.itemsSummaryAr}</div>
        <div className="text-caption text-ink-muted">
          نهاية مهلة التقييم: {formatPalestineDateTime(activeOrder.windowExpiresAt)}
        </div>
      </div>
      <MyReview {...props} />
      {activeOrder.roleInOrder === 'seller' && pubRev && (
        <SellerReviewResponse
          order={activeOrder}
          review={pubRev}
          form={props.form}
          onFormChange={props.onFormChange}
          isSubmittingReply={props.isSubmittingReply}
          onSubmitReply={props.onSubmitReply}
          isSubmittingChallenge={props.isSubmittingChallenge}
          onSubmitChallenge={props.onSubmitChallenge}
        />
      )}
    </div>
  );
}
