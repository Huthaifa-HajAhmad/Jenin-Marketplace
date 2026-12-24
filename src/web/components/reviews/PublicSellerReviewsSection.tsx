import { VerifiedMerchantBadge } from '@web/components/Badges';
import { Card } from '@web/components/ui';
import type { PublicSellerReviewsResponse } from '@web/lib/review-api';

interface PublicSellerReviewsSectionProps {
  sellerReviewsData: PublicSellerReviewsResponse | undefined;
}

type PublicReview = PublicSellerReviewsResponse['reviews'][number];

function Digits({ value }: { value: string | number }) {
  return (
    <bdi dir="ltr" className="tabular-nums">
      {value}
    </bdi>
  );
}

/** The seller's average scores and number of completed sales. */
function ReviewSummary({ data }: { data: PublicSellerReviewsResponse }) {
  const stats = [
    { label: 'دقة الوصف', val: data.summary.averageAccuracy },
    { label: 'حالة القطعة', val: data.summary.averageCondition },
    { label: 'التواصل', val: data.summary.averageCommunication },
    { label: 'التجهيز', val: data.summary.averagePreparation },
    { label: 'مبيعات مكتملة', val: data.seller.completedSalesCount },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <div className="rounded-tile bg-brand-soft p-3 text-center">
        <div className="text-caption font-medium text-brand">التقييم العام</div>
        <div className="mt-0.5 text-heading font-bold text-ink">
          <Digits value={`${data.summary.averageOverall} / 5`} />
        </div>
        <div className="text-caption text-ink-muted">
          (<Digits value={data.summary.reviewCount} /> تقييم)
        </div>
      </div>
      {stats.map((stat) => (
        <div key={stat.label} className="rounded-tile bg-sunken p-3 text-center">
          <div className="text-caption text-ink-muted">{stat.label}</div>
          <div className="mt-1 text-subhead font-bold text-ink">
            <Digits value={stat.val} />
          </div>
        </div>
      ))}
    </div>
  );
}

function ReviewArticle({ review: rev }: { review: PublicReview }) {
  const subScores = [
    { label: 'الدقة', val: rev.accuracyRating },
    { label: 'الحالة', val: rev.conditionRating },
    { label: 'التواصل', val: rev.communicationRating },
    { label: 'التجهيز', val: rev.preparationRating },
  ];
  return (
    <article className="space-y-2 rounded-tile bg-sunken p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-caption">
        <span className="text-subhead font-bold text-ink">{rev.reviewerAlias}</span>
        <span className="font-semibold text-brand">
          <Digits value={`${rev.overallRating} / 5`} /> نجوم
        </span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-caption text-ink-muted">
        {subScores.map((score) => (
          <span key={score.label}>
            {score.label}: <Digits value={score.val ?? rev.overallRating} />
          </span>
        ))}
      </div>
      {rev.commentAr ? (
        <p className="text-body text-ink">{rev.commentAr}</p>
      ) : rev.moderationStatus === 'redacted' ? (
        <p className="text-caption italic text-ink-muted">تم حجب نص التعليق بعد مراجعة إدارية.</p>
      ) : null}
      {rev.reply && (
        <div className="rounded-control bg-brand-soft p-3 text-caption text-brand">
          <strong>رد البائع العام:</strong> {rev.reply.bodyAr}
        </div>
      )}
    </article>
  );
}

function ReviewList({ reviews }: { reviews: PublicReview[] }) {
  if (reviews.length === 0) {
    return <p className="text-caption text-ink-muted">لا توجد تقييمات علنية مكشوفة لهذا البائع بعد.</p>;
  }
  return (
    <div className="space-y-3">
      {reviews.map((rev) => (
        <ReviewArticle key={rev.id} review={rev} />
      ))}
    </div>
  );
}

/** The seller's revealed public reviews, with average scores. */
export function PublicSellerReviewsSection({ sellerReviewsData }: PublicSellerReviewsSectionProps) {
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-heading font-bold text-ink">
          التقييمات العامة للبائع
          {sellerReviewsData ? ` — ${sellerReviewsData.seller.displayName}` : ''}
        </h2>
        {sellerReviewsData?.seller.isVerifiedMerchant && <VerifiedMerchantBadge />}
      </div>
      {sellerReviewsData ? (
        <>
          {sellerReviewsData.summary.reviewCount > 0 && <ReviewSummary data={sellerReviewsData} />}
          <ReviewList reviews={sellerReviewsData.reviews} />
        </>
      ) : (
        <p className="text-caption text-ink-muted">يُفعَّل بعد اختيار طلب.</p>
      )}
    </Card>
  );
}
