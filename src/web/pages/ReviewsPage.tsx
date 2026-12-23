import { Lock, Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import { InlineError, InlineNotice } from '@web/components/InlineMessages';
import { PrivateBuyerAndModerationSection } from '@web/components/reviews/PrivateBuyerAndModerationSection';
import { PublicSellerReviewsSection } from '@web/components/reviews/PublicSellerReviewsSection';
import { ReviewOrderPicker } from '@web/components/reviews/ReviewOrderPicker';
import { ReviewSubmissionPanel } from '@web/components/reviews/ReviewSubmissionPanel';
import { useReviewsPage, type ReviewsPageState } from '@web/components/reviews/use-reviews-page';
import { buttonClass, Card, EmptyState } from '@web/components/ui';

function PhoneRequired() {
  return (
    <div className="space-y-6">
      <header className="flex items-center gap-2.5">
        <Star className="size-6 shrink-0 text-brand" aria-hidden="true" />
        <h1 className="m-0 text-title font-bold text-ink">التقييمات</h1>
      </header>
      <Card>
        <EmptyState
          icon={Lock}
          title="تأكيد رقم الهاتف مطلوب"
          action={
            <Link to="/auth" className={buttonClass({ variant: 'primary' })}>
              دخول وتوثيق الهاتف
            </Link>
          }
        />
      </Card>
    </div>
  );
}

function ReviewOrdersCard({ page }: { page: ReviewsPageState }) {
  const { activeOrder, actions } = page;
  return (
    <Card className="space-y-4">
      <h2 className="m-0 text-heading font-bold text-ink">الطلبات المؤهلة للتقييم</h2>
      <ReviewOrderPicker page={page} />
      {activeOrder && (
        <ReviewSubmissionPanel
          activeOrder={activeOrder}
          form={actions.form}
          onFormChange={actions.onFormChange}
          isSubmittingReview={actions.submit.isPending}
          onSubmitReview={() => actions.submit.mutate()}
          isSubmittingReply={actions.reply.isPending}
          onSubmitReply={(reviewId) => actions.reply.mutate(reviewId)}
          isSubmittingChallenge={actions.challenge.isPending}
          onSubmitChallenge={(reviewId) => actions.challenge.mutate(reviewId)}
        />
      )}
    </Card>
  );
}

function SellerReviews({ page }: { page: ReviewsPageState }) {
  if (page.activeOrder) return <PublicSellerReviewsSection sellerReviewsData={page.lookups.sellerReviews.data} />;
  return (
    <Card className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="m-0 text-heading font-bold text-ink">التقييمات العامة للبائع</h2>
      <span className="text-caption text-ink-muted">يُفعَّل بعد اختيار طلب</span>
    </Card>
  );
}

/** Blind two-way reviews: rate your orders, see the seller's public reviews, and (staff) moderate. */
export function ReviewsPage() {
  const page = useReviewsPage();
  const { actions, lookups } = page;
  if (page.me.isLoading) {
    return (
      <p role="status" className="m-0 py-6 text-body text-ink-muted">
        جارٍ التحميل...
      </p>
    );
  }
  if (!page.user?.phoneVerified) return <PhoneRequired />;
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <div className="flex items-center gap-2.5">
          <Star className="size-6 shrink-0 text-brand" aria-hidden="true" />
          <h1 className="m-0 text-title font-bold text-ink">التقييمات</h1>
        </div>
      </header>
      {actions.feedback.notice && <InlineNotice>{actions.feedback.notice}</InlineNotice>}
      {actions.feedback.errorMsg && <InlineError>{actions.feedback.errorMsg}</InlineError>}
      <ReviewOrdersCard page={page} />
      <SellerReviews page={page} />
      <PrivateBuyerAndModerationSection
        activeOrder={page.activeOrder}
        isStaff={page.isStaff}
        lookupBuyerId={lookups.lookupBuyerId}
        onLookupBuyerIdChange={lookups.setLookupBuyerId}
        privateBuyerData={lookups.privateBuyer.data}
        adminChallenges={lookups.adminChallenges.data?.items}
        resolutionNotes={actions.resolutionNotes}
        onResolutionNoteChange={actions.setResolutionNote}
        isResolvingChallenge={actions.resolveChallenge.isPending}
        onResolveChallenge={(challengeId, decision) => actions.resolveChallenge.mutate({ challengeId, decision })}
      />
    </div>
  );
}
