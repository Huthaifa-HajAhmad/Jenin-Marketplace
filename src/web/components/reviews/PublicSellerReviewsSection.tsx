import { useQuery } from '@tanstack/react-query';
import { fetchPublicSellerReviews } from '@web/lib/review-api';
import { ShieldCheck } from 'lucide-react';
import type { PublicSellerReviewsResponse } from '@web/lib/review-api';

interface PublicSellerReviewsSectionProps {
  sellerReviewsData: PublicSellerReviewsResponse | undefined;
}

export function PublicSellerReviewsSection({
  sellerReviewsData,
}: PublicSellerReviewsSectionProps) {
  return (
    <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-lg font-bold text-[#1b211d]">
          التقييمات العامة للبائع
          {sellerReviewsData ? ` — ${sellerReviewsData.seller.displayName}` : ''}
        </h2>
        {sellerReviewsData?.seller.isVerifiedMerchant && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#eaf3ee] px-2.5 py-1 text-xs font-semibold text-[#295b42]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>بائع موثّق</span>
          </span>
        )}
      </div>

      {sellerReviewsData ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-xl border border-[#295b42]/30 bg-[#eaf3ee] p-3 text-center">
              <div className="text-[11px] text-[#295b42]">التقييم العام</div>
              <div className="text-lg font-bold text-[#1b211d]">
                {sellerReviewsData.summary.averageOverall} / 5
              </div>
              <div className="text-[11px] text-[#4c5750]">
                ({sellerReviewsData.summary.reviewCount} تقييم)
              </div>
            </div>
            {[
              { label: 'دقة الوصف', val: sellerReviewsData.summary.averageAccuracy },
              { label: 'حالة القطعة', val: sellerReviewsData.summary.averageCondition },
              { label: 'التواصل', val: sellerReviewsData.summary.averageCommunication },
              { label: 'التجهيز', val: sellerReviewsData.summary.averagePreparation },
              { label: 'مبيعات مكتملة', val: sellerReviewsData.seller.completedSalesCount },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3 text-center"
              >
                <div className="text-[11px] text-[#4c5750]">{stat.label}</div>
                <div className="text-base font-bold text-[#1b211d]">{stat.val}</div>
              </div>
            ))}
          </div>

          {sellerReviewsData.reviews.length === 0 ? (
            <p className="text-xs text-[#4c5750]">
              لا توجد تقييمات علنية مكشوفة لهذا البائع بعد.
            </p>
          ) : (
            <div className="space-y-3">
              {sellerReviewsData.reviews.map((rev) => (
                <article
                  key={rev.id}
                  className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[#1b211d]">{rev.reviewerAlias}</span>
                    <span className="font-semibold text-[#295b42]">
                      {rev.overallRating} / 5 نجوم
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px] text-[#4c5750]">
                    <span>الدقة: {rev.accuracyRating ?? rev.overallRating}</span>
                    <span>• الحالة: {rev.conditionRating ?? rev.overallRating}</span>
                    <span>• التواصل: {rev.communicationRating ?? rev.overallRating}</span>
                    <span>• التجهيز: {rev.preparationRating ?? rev.overallRating}</span>
                  </div>
                  {rev.commentAr ? (
                    <p className="m-0 text-xs text-[#1b211d]">{rev.commentAr}</p>
                  ) : rev.moderationStatus === 'redacted' ? (
                    <p className="m-0 text-xs italic text-[#4c5750]">
                      تم حجب نص التعليق بعد مراجعة إدارية.
                    </p>
                  ) : null}
                  {rev.reply && (
                    <div className="rounded-lg border border-[#295b42]/20 bg-[#eaf3ee] p-2.5 text-xs text-[#295b42]">
                      <strong>رد البائع العام:</strong> {rev.reply.bodyAr}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      ) : (
        <p className="text-xs text-[#4c5750]">اختر طلباً لعرض التقييمات العامة للبائع.</p>
      )}
    </section>
  );
}

export function ListingSellerReviews({ sellerId }: { sellerId: string }) {
  const { data } = useQuery({
    queryKey: ['seller-reviews', sellerId],
    queryFn: () => fetchPublicSellerReviews(sellerId),
  });
  if (!data?.reviews.length) return null;
  return (
    <div className="lg:col-span-12">
      <PublicSellerReviewsSection sellerReviewsData={data} />
    </div>
  );
}
