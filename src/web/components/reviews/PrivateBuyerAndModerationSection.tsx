import { EyeOff } from 'lucide-react';
import {
  BUYER_RELIABILITY_LABELS_AR,
  REVIEW_CHALLENGE_CATEGORY_LABELS_AR,
  REVIEW_CHALLENGE_STATUS_LABELS_AR,
  type ReviewChallengeDecision,
} from '@domain/reviews/rules';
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

export function PrivateBuyerAndModerationSection({
  activeOrder,
  isStaff,
  lookupBuyerId,
  onLookupBuyerIdChange,
  privateBuyerData,
  adminChallenges,
  resolutionNotes,
  onResolutionNoteChange,
  isResolvingChallenge,
  onResolveChallenge,
}: PrivateBuyerAndModerationSectionProps) {
  return (
    <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-4">
      <div className="flex items-center gap-2">
        <EyeOff className="h-5 w-5 text-[#295b42]" aria-hidden="true" />
        <h2 className="m-0 text-lg font-bold text-[#1b211d]">
          3. معلومات المشتري الخاصة (سجل داخلي غير علني)
        </h2>
      </div>

      <p className="m-0 text-xs text-[#4c5750]">
        تقييمات المشترين محفوظة داخلياً ولا تُعرض في الملفات العامة أبداً، كما يتم الفصل بين مؤشرات الموثوقية الموثّقة والآراء الشخصية، ولا يُعاقَب أي مشتري بسبب إرجاع مبرّر.
      </p>

      {activeOrder?.roleInOrder === 'seller' && activeOrder.myReview && (
        <div className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3.5 text-xs space-y-1">
          <div className="font-semibold text-[#1b211d]">
            تقييمك الداخلي المسجّل للمشتري ({activeOrder.buyerAlias})
          </div>
          <div>
            المؤشر الموثّق:{' '}
            {activeOrder.myReview.buyerReliabilityTag
              ? BUYER_RELIABILITY_LABELS_AR[activeOrder.myReview.buyerReliabilityTag]
              : '-'}
          </div>
          <div>
            الأثر على سجل الموثوقية:{' '}
            {activeOrder.myReview.countsAgainstReliability
              ? 'مُحتسب ضمن سجل التأخير أو الرفض غير المبرّر'
              : 'لا يؤثر سلباً على موثوقية المشتري'}
          </div>
          {activeOrder.myReview.subjectiveNoteAr && (
            <div>الملاحظة الداخلية: {activeOrder.myReview.subjectiveNoteAr}</div>
          )}
        </div>
      )}

      {isStaff && (
        <div className="space-y-4 border-t border-[#e4dfd4] pt-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className="space-y-1 text-xs">
              <span className="block font-semibold text-[#1b211d]">
                عرض السجل الداخلي لمشتري (معرّف المستخدم للإدارة)
              </span>
              <input
                type="text"
                value={lookupBuyerId}
                onChange={(e) => onLookupBuyerIdChange(e.target.value)}
                placeholder={activeOrder?.buyerId ?? 'usr_...'}
                className="rounded-lg border border-[#c9c1b0] bg-white px-3 py-1.5 text-xs"
              />
            </label>
          </div>

          {privateBuyerData && (
            <div className="rounded-xl border border-[#295b42]/25 bg-[#faf8f4] p-4 space-y-3">
              <div className="text-sm font-bold text-[#1b211d]">
                السجل الداخلي للمشتري: {privateBuyerData.buyer.aliasName} (
                {privateBuyerData.buyer.area})
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
                <div className="rounded-lg bg-white p-2.5 border border-[#e4dfd4]">
                  <div className="text-[#4c5750]">استلام موثوق</div>
                  <div className="font-bold text-[#295b42]">
                    {privateBuyerData.documentedReliability.reliablePickupCount}
                  </div>
                </div>
                <div className="rounded-lg bg-white p-2.5 border border-[#e4dfd4]">
                  <div className="text-[#4c5750]">إرجاع مبرّر (محمي)</div>
                  <div className="font-bold text-[#1b211d]">
                    {privateBuyerData.documentedReliability.justifiedReturnCount}
                  </div>
                </div>
                <div className="rounded-lg bg-white p-2.5 border border-[#e4dfd4]">
                  <div className="text-[#4c5750]">رفض غير مبرّر</div>
                  <div className="font-bold text-(--accent-terracotta)">
                    {privateBuyerData.documentedReliability.unjustifiedRefusalCount}
                  </div>
                </div>
                <div className="rounded-lg bg-white p-2.5 border border-[#e4dfd4]">
                  <div className="text-[#4c5750]">حالات مؤثرة فعلياً</div>
                  <div className="font-bold text-(--accent-terracotta)">
                    {privateBuyerData.documentedReliability.penalizedIncidentCount}
                  </div>
                </div>
              </div>

              {privateBuyerData.documentedReliability.records.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#1b211d]">
                    سجل الموثوقية الموثّق:
                  </div>
                  {privateBuyerData.documentedReliability.records.map((rec) => (
                    <div
                      key={rec.id}
                      className="rounded-lg bg-white p-2.5 border border-[#e4dfd4] text-xs flex flex-wrap justify-between gap-2"
                    >
                      <span className="font-semibold">{rec.sellerAlias}</span>
                      <span className="text-[#4c5750]">
                        {rec.buyerReliabilityTag
                          ? BUYER_RELIABILITY_LABELS_AR[rec.buyerReliabilityTag]
                          : '-'}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {privateBuyerData.subjectiveFeedback.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#1b211d]">
                    الآراء والملاحظات الداخلية المنفصلة عن الموثوقية:
                  </div>
                  {privateBuyerData.subjectiveFeedback.map((fb) => (
                    <div
                      key={fb.id}
                      className="rounded-lg bg-white p-2.5 border border-[#e4dfd4] text-xs space-y-1"
                    >
                      <div className="flex justify-between">
                        <span className="font-semibold">{fb.sellerAlias}</span>
                        <span>{fb.overallRating} / 5</span>
                      </div>
                      {fb.subjectiveNoteAr && <div>{fb.subjectiveNoteAr}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-3 border-t border-[#e4dfd4] pt-4">
            <h3 className="m-0 text-sm font-bold text-[#1b211d]">
              مراجعة اعتراضات التقييمات (للإدارة)
            </h3>
            {!adminChallenges || adminChallenges.length === 0 ? (
              <p className="m-0 text-xs text-[#4c5750]">لا توجد اعتراضات مسجّلة حالياً.</p>
            ) : (
              <div className="space-y-3">
                {adminChallenges.map((ch) => (
                  <div
                    key={ch.id}
                    className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3.5 text-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#1b211d]">
                        اعتراض من {ch.challengerDisplayName} ضد تقييم {ch.reviewerAlias} (
                        {ch.overallRating} / 5)
                      </span>
                      <span className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-(--accent-terracotta)">
                        {REVIEW_CHALLENGE_STATUS_LABELS_AR[ch.status]}
                      </span>
                    </div>
                    <div className="text-[#4c5750]">
                      التصنيف: {REVIEW_CHALLENGE_CATEGORY_LABELS_AR[ch.category]} — السبب:{' '}
                      {ch.reasonAr}
                    </div>
                    {ch.commentAr && (
                      <div className="rounded-lg bg-white p-2 border border-[#e4dfd4]">
                        نص التقييم: {ch.commentAr}
                      </div>
                    )}
                    {ch.status === 'open' ? (
                      <div className="space-y-2 pt-1">
                        <input
                          type="text"
                          disabled={isResolvingChallenge}
                          value={resolutionNotes[ch.id] ?? ''}
                          onChange={(e) => onResolutionNoteChange(ch.id, e.target.value)}
                          placeholder="ملاحظة قرار المراجعة الإدارية..."
                          className="w-full rounded-lg border border-[#c9c1b0] bg-white px-2.5 py-1.5 text-xs disabled:opacity-50"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={isResolvingChallenge}
                            onClick={() => onResolveChallenge(ch.id, 'uphold_review')}
                            className="rounded-lg bg-[#295b42] px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                          >
                            إبقاء التقييم
                          </button>
                          <button
                            type="button"
                            disabled={isResolvingChallenge}
                            onClick={() => onResolveChallenge(ch.id, 'redact_comment')}
                            className="rounded-lg border border-[#7c5c2b] bg-[#f4ede2] px-3 py-1 text-xs font-semibold text-[#7c5c2b] disabled:opacity-50"
                          >
                            حجب التعليق فقط
                          </button>
                          <button
                            type="button"
                            disabled={isResolvingChallenge}
                            onClick={() => onResolveChallenge(ch.id, 'hide_review')}
                            className="rounded-lg bg-[#b4532e] px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                          >
                            إزالة التقييم
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-[#295b42]">
                        ملاحظة القرار: {ch.resolutionNoteAr ?? '-'}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
