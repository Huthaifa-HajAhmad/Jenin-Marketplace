import { Flag, MessageSquare } from 'lucide-react';
import {
  REVIEW_CHALLENGE_CATEGORY_LABELS_AR,
  REVIEW_CHALLENGE_STATUS_LABELS_AR,
  type ReviewChallengeCategory,
} from '@domain/reviews/rules';
import type { ReviewFormChange, ReviewFormState } from '@web/components/reviews/use-review-actions';
import { Badge, Button, Field, Select, Textarea } from '@web/components/ui';
import type { MyReviewOrderDto } from '@web/lib/review-api';

type PublicReview = NonNullable<MyReviewOrderDto['publicSellerReview']>;
type FormProps = { form: ReviewFormState; onFormChange: ReviewFormChange };

/** The review the buyer left, with the seller's reply and any challenge already filed. */
function ReceivedReview({ review }: { review: PublicReview }) {
  const redacted = review.moderationStatus === 'redacted';
  return (
    <div className="space-y-2 rounded-tile bg-sunken p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-subhead font-bold text-ink">
          تقييم المشتري (
          <bdi dir="ltr" className="tabular-nums">
            {review.overallRating} / 5
          </bdi>
          )
        </span>
        <Badge tone={redacted ? 'neutral' : 'brand'}>{redacted ? 'تم حجب نص التعليق إدارياً' : 'منشور علناً'}</Badge>
      </div>
      {review.commentAr && <p className="m-0 text-body text-ink">{review.commentAr}</p>}
      {review.reply && (
        <div className="rounded-control bg-brand-soft p-3 text-caption text-brand">
          <strong>ردك العام:</strong> {review.reply.bodyAr}
        </div>
      )}
      {review.challenge && (
        <div className="rounded-control bg-accent-soft p-3 text-caption text-accent">
          <strong>حالة الاعتراض:</strong> {REVIEW_CHALLENGE_STATUS_LABELS_AR[review.challenge.status]} —{' '}
          {REVIEW_CHALLENGE_CATEGORY_LABELS_AR[review.challenge.category]}
        </div>
      )}
    </div>
  );
}

function ReplyForm({ form, onFormChange, pending, onSubmit }: FormProps & { pending: boolean; onSubmit: () => void }) {
  return (
    <div className="space-y-2.5">
      <Field label="إضافة رد عام للبائع على التقييم">
        {(control) => (
          <Textarea
            {...control}
            rows={2}
            value={form.replyTextAr}
            onChange={(e) => onFormChange('replyTextAr', e.target.value)}
            placeholder="اكتب رداً مهنياً عاماً يظهر أسفل التقييم..."
          />
        )}
      </Field>
      <Button type="button" size="sm" disabled={pending || form.replyTextAr.trim().length < 2} onClick={onSubmit} fullWidthOnMobile>
        <MessageSquare className="size-4" aria-hidden="true" />
        <span>{pending ? 'جارٍ النشر...' : 'نشر الرد العام'}</span>
      </Button>
    </div>
  );
}

function ChallengeForm({ form, onFormChange, pending, onSubmit }: FormProps & { pending: boolean; onSubmit: () => void }) {
  return (
    <div className="space-y-3 border-t border-line pt-4">
      <div className="flex items-center gap-1.5 text-subhead font-semibold text-accent">
        <Flag className="size-4" aria-hidden="true" />
        <span>الاعتراض على التقييم</span>
      </div>
      <Field label="سبب الاعتراض">
        {(control) => (
          <Select
            {...control}
            value={form.challengeCategory}
            onChange={(e) => onFormChange('challengeCategory', e.target.value as ReviewChallengeCategory)}
          >
            {(Object.keys(REVIEW_CHALLENGE_CATEGORY_LABELS_AR) as ReviewChallengeCategory[]).map((cat) => (
              <option key={cat} value={cat}>
                {REVIEW_CHALLENGE_CATEGORY_LABELS_AR[cat]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Textarea
        aria-label="تفاصيل الاعتراض"
        rows={2}
        value={form.challengeReasonAr}
        onChange={(e) => onFormChange('challengeReasonAr', e.target.value)}
        placeholder="وضّح سبب اعتراضك ليتم التحقق منه إدارياً..."
      />
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={pending || form.challengeReasonAr.trim().length < 5}
        onClick={onSubmit}
        fullWidthOnMobile
      >
        {pending ? 'جارٍ الإرسال...' : 'تقديم اعتراض للمراجعة'}
      </Button>
    </div>
  );
}

interface SellerReviewResponseProps extends FormProps {
  order: MyReviewOrderDto;
  review: PublicReview;
  isSubmittingReply: boolean;
  onSubmitReply: (reviewId: string) => void;
  isSubmittingChallenge: boolean;
  onSubmitChallenge: (reviewId: string) => void;
}

/** For the seller: the buyer's public review, with a public reply and a one-time challenge. */
export function SellerReviewResponse({ order, review, form, onFormChange, ...actions }: SellerReviewResponseProps) {
  return (
    <div className="space-y-4 border-t border-line pt-4">
      <ReceivedReview review={review} />
      {order.canReply && (
        <ReplyForm
          form={form}
          onFormChange={onFormChange}
          pending={actions.isSubmittingReply}
          onSubmit={() => actions.onSubmitReply(review.id)}
        />
      )}
      {order.canChallenge && (
        <ChallengeForm
          form={form}
          onFormChange={onFormChange}
          pending={actions.isSubmittingChallenge}
          onSubmit={() => actions.onSubmitChallenge(review.id)}
        />
      )}
    </div>
  );
}
