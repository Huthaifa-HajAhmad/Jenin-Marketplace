import { EyeOff, Flag, MessageSquare } from 'lucide-react';
import {
  BUYER_RELIABILITY_LABELS_AR,
  REVIEW_CHALLENGE_CATEGORY_LABELS_AR,
  REVIEW_CHALLENGE_STATUS_LABELS_AR,
  type BuyerReliabilityTag,
  type ReviewChallengeCategory,
} from '@domain/reviews/rules';
import { formatPalestineDateTime } from '@web/lib/formatters';
import type { MyReviewOrderDto } from '@web/lib/review-api';

const RATING_OPTIONS = [5, 4, 3, 2, 1] as const;

export interface ReviewFormState {
  overallRating: number;
  accuracyRating: number;
  conditionRating: number;
  communicationRating: number;
  preparationRating: number;
  commentAr: string;
  buyerReliabilityTag: BuyerReliabilityTag;
  subjectiveNoteAr: string;
  replyTextAr: string;
  challengeCategory: ReviewChallengeCategory;
  challengeReasonAr: string;
}

interface ReviewSubmissionPanelProps {
  activeOrder: MyReviewOrderDto;
  form: ReviewFormState;
  onFormChange: <K extends keyof ReviewFormState>(key: K, value: ReviewFormState[K]) => void;
  isSubmittingReview: boolean;
  onSubmitReview: () => void;
  isSubmittingReply: boolean;
  onSubmitReply: (reviewId: string) => void;
  isSubmittingChallenge: boolean;
  onSubmitChallenge: (reviewId: string) => void;
}

export function ReviewSubmissionPanel({
  activeOrder,
  form,
  onFormChange,
  isSubmittingReview,
  onSubmitReview,
  isSubmittingReply,
  onSubmitReply,
  isSubmittingChallenge,
  onSubmitChallenge,
}: ReviewSubmissionPanelProps) {
  const pubRev = activeOrder.publicSellerReview;

  return (
    <div className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-bold text-[#1b211d]">
          الطلب المحدد: {activeOrder.itemsSummaryAr}
        </div>
        <div className="text-xs text-[#4c5750]">
          نهاية مهلة التقييم: {formatPalestineDateTime(activeOrder.windowExpiresAt)}
        </div>
      </div>

      {activeOrder.canSubmitReview ? (
        <div className="space-y-3">
          {activeOrder.roleInOrder === 'buyer' ? (
            <>
              <p className="m-0 text-xs text-[#4c5750]">
                تقييمك للبائع سيكون علنياً بعد كشف التقييم المتبادل أو انتهاء مهلة 7 أيام، ويشمل الدقة والحالة والتواصل والتجهيز.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {(
                  [
                    { label: 'التجربة العامة', key: 'overallRating', value: form.overallRating },
                    { label: 'دقة الوصف', key: 'accuracyRating', value: form.accuracyRating },
                    { label: 'حالة القطعة', key: 'conditionRating', value: form.conditionRating },
                    { label: 'التواصل', key: 'communicationRating', value: form.communicationRating },
                    { label: 'التجهيز والالتزام', key: 'preparationRating', value: form.preparationRating },
                  ] as const
                ).map((field) => (
                  <label key={field.label} className="block space-y-1 text-xs">
                    <span className="font-semibold text-[#1b211d]">{field.label}</span>
                    <select
                      aria-label={field.label}
                      value={field.value}
                      onChange={(e) => onFormChange(field.key, Number(e.target.value))}
                      className="w-full rounded-lg border border-[#c9c1b0] bg-white px-2.5 py-1.5 text-xs text-[#1b211d]"
                    >
                      {RATING_OPTIONS.map((n) => (
                        <option key={n} value={n}>
                          {n} / 5
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-[#1b211d]">
                  تعليق عام عن تجربة الشراء (اختياري — يُمنع مشاركة أرقام أو روابط)
                </span>
                <textarea
                  rows={3}
                  value={form.commentAr}
                  onChange={(e) => onFormChange('commentAr', e.target.value)}
                  placeholder="مثال: القطعة مطابقة للقياسات والوصف ونظيفة جداً."
                  className="w-full rounded-xl border border-[#c9c1b0] bg-white p-2.5 text-xs text-[#1b211d]"
                />
              </label>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 rounded-lg border border-[#295b42]/25 bg-[#eaf3ee] p-2.5 text-xs text-[#295b42]">
                <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  تقييم المشتري يبقى داخلياً وخاصاً بالإدارة فقط، ويفصل بين الموثوقية الموثّقة والرأي الشخصي، ولا يُعاقَب المشتري على الإرجاع المبرّر.
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold text-[#1b211d]">التقييم العام الداخلي للمشتري</span>
                  <select
                    aria-label="التقييم العام الداخلي للمشتري"
                    value={form.overallRating}
                    onChange={(e) => onFormChange('overallRating', Number(e.target.value))}
                    className="w-full rounded-lg border border-[#c9c1b0] bg-white px-2.5 py-1.5 text-xs text-[#1b211d]"
                  >
                    {RATING_OPTIONS.map((n) => (
                      <option key={n} value={n}>
                        {n} / 5
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold text-[#1b211d]">مؤشر الموثوقية الموثّق</span>
                  <select
                    aria-label="مؤشر الموثوقية الموثّق"
                    value={form.buyerReliabilityTag}
                    onChange={(e) =>
                      onFormChange('buyerReliabilityTag', e.target.value as BuyerReliabilityTag)
                    }
                    className="w-full rounded-lg border border-[#c9c1b0] bg-white px-2.5 py-1.5 text-xs text-[#1b211d]"
                  >
                    {(Object.keys(BUYER_RELIABILITY_LABELS_AR) as BuyerReliabilityTag[]).map(
                      (tag) => (
                        <option key={tag} value={tag}>
                          {BUYER_RELIABILITY_LABELS_AR[tag]}
                        </option>
                      ),
                    )}
                  </select>
                </label>
              </div>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-[#1b211d]">
                  ملاحظة داخلية خاصة (اختيارية — لا تظهر علناً)
                </span>
                <textarea
                  rows={2}
                  value={form.subjectiveNoteAr}
                  onChange={(e) => onFormChange('subjectiveNoteAr', e.target.value)}
                  placeholder="مثال: حضر المشتري في الموعد المحدد دون تأخير."
                  className="w-full rounded-xl border border-[#c9c1b0] bg-white p-2.5 text-xs text-[#1b211d]"
                />
              </label>
            </>
          )}

          <button
            type="button"
            disabled={isSubmittingReview}
            onClick={onSubmitReview}
            className="rounded-xl bg-[#295b42] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            {isSubmittingReview ? 'جاري الإرسال...' : 'إرسال التقييم'}
          </button>
        </div>
      ) : activeOrder.myReview ? (
        <div className="space-y-1 text-xs text-[#1b211d]">
          <div className="font-semibold text-[#295b42]">
            تم إرسال تقييمك ({activeOrder.myReview.overallRating} / 5)
          </div>
          {!activeOrder.revealState.isRevealed && (
            <p className="m-0 text-[#4c5750]">
              تقييمك محفوظ ومخفي حالياً بانتظار تقييم الطرف الآخر أو انتهاء مهلة 7 أيام.
            </p>
          )}
        </div>
      ) : (
        <p className="m-0 text-xs text-[#4c5750]">
          انتهت مهلة التقييم (7 أيام من التسليم) لهذا الطلب.
        </p>
      )}

      {activeOrder.roleInOrder === 'seller' && pubRev && (
        <div className="border-t border-[#e4dfd4] pt-4 space-y-4">
          <div className="rounded-xl border border-[#e4dfd4] bg-white p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#1b211d]">
                تقييم المشتري المكشوف ({pubRev.overallRating} / 5)
              </span>
              <span className="text-[#4c5750]">
                {pubRev.moderationStatus === 'redacted'
                  ? 'تم حجب نص التعليق إدارياً'
                  : 'منشور علناً'}
              </span>
            </div>
            {pubRev.commentAr && <p className="m-0 text-xs text-[#1b211d]">{pubRev.commentAr}</p>}
            {pubRev.reply && (
              <div className="mt-2 rounded-lg bg-[#eaf3ee] p-2.5 text-xs text-[#295b42]">
                <strong>ردك العام:</strong> {pubRev.reply.bodyAr}
              </div>
            )}
            {pubRev.challenge && (
              <div className="mt-2 rounded-lg bg-[#fceee8] p-2.5 text-xs text-(--accent-terracotta)">
                <strong>حالة الاعتراض:</strong>{' '}
                {REVIEW_CHALLENGE_STATUS_LABELS_AR[pubRev.challenge.status]} —{' '}
                {REVIEW_CHALLENGE_CATEGORY_LABELS_AR[pubRev.challenge.category]}
              </div>
            )}
          </div>

          {activeOrder.canReply && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#1b211d]">
                إضافة رد عام للبائع على التقييم
              </label>
              <textarea
                rows={2}
                value={form.replyTextAr}
                onChange={(e) => onFormChange('replyTextAr', e.target.value)}
                placeholder="اكتب رداً مهنياً عاماً يظهر أسفل التقييم..."
                className="w-full rounded-xl border border-[#c9c1b0] bg-white p-2.5 text-xs text-[#1b211d]"
              />
              <button
                type="button"
                disabled={isSubmittingReply || form.replyTextAr.trim().length < 2}
                onClick={() => onSubmitReply(pubRev.id)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#295b42] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                <span>نشر الرد العام</span>
              </button>
            </div>
          )}

          {activeOrder.canChallenge && (
            <div className="space-y-2 border-t border-[#e4dfd4] pt-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-(--accent-terracotta)">
                <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>الاعتراض على التقييم (مراجعة إدارية)</span>
              </div>
              <select
                aria-label="سبب الاعتراض"
                value={form.challengeCategory}
                onChange={(e) =>
                  onFormChange('challengeCategory', e.target.value as ReviewChallengeCategory)
                }
                className="w-full rounded-lg border border-[#c9c1b0] bg-white px-2.5 py-1.5 text-xs text-[#1b211d]"
              >
                {(
                  Object.keys(REVIEW_CHALLENGE_CATEGORY_LABELS_AR) as ReviewChallengeCategory[]
                ).map((cat) => (
                  <option key={cat} value={cat}>
                    {REVIEW_CHALLENGE_CATEGORY_LABELS_AR[cat]}
                  </option>
                ))}
              </select>
              <textarea
                rows={2}
                value={form.challengeReasonAr}
                onChange={(e) => onFormChange('challengeReasonAr', e.target.value)}
                placeholder="وضّح سبب اعتراضك ليتم التحقق منه إدارياً..."
                className="w-full rounded-xl border border-[#c9c1b0] bg-white p-2.5 text-xs text-[#1b211d]"
              />
              <button
                type="button"
                disabled={isSubmittingChallenge || form.challengeReasonAr.trim().length < 5}
                onClick={() => onSubmitChallenge(pubRev.id)}
                className="rounded-xl border border-[#b4532e] bg-[#fceee8] px-3.5 py-1.5 text-xs font-semibold text-(--accent-terracotta) disabled:opacity-50"
              >
                تقديم اعتراض للمراجعة
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
