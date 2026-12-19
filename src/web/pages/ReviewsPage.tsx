import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Lock, Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ReviewChallengeDecision } from '@domain/reviews/rules';
import { Money } from '@web/components/Badges';
import { PrivateBuyerAndModerationSection } from '@web/components/reviews/PrivateBuyerAndModerationSection';
import { PublicSellerReviewsSection } from '@web/components/reviews/PublicSellerReviewsSection';
import {
  ReviewSubmissionPanel,
  type ReviewFormState,
} from '@web/components/reviews/ReviewSubmissionPanel';
import { fetchMe } from '@web/lib/api';
import { formatPalestineDateTime } from '@web/lib/formatters';
import {
  createReviewChallengeApi,
  fetchAdminReviewChallenges,
  fetchMyReviewOrders,
  fetchPrivateBuyerFeedback,
  fetchPublicSellerReviews,
  postSellerReplyApi,
  resolveAdminReviewChallengeApi,
  submitOrderReviewApi,
} from '@web/lib/review-api';

const INITIAL_FORM_STATE: ReviewFormState = {
  overallRating: 5,
  accuracyRating: 5,
  conditionRating: 5,
  communicationRating: 5,
  preparationRating: 5,
  commentAr: '',
  buyerReliabilityTag: 'reliable_pickup',
  subjectiveNoteAr: '',
  replyTextAr: '',
  challengeCategory: 'inaccurate_claim',
  challengeReasonAr: '',
};

export function ReviewsPage() {
  const qc = useQueryClient();
  const { data: meData } = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const user = meData?.user ?? null;
  const isStaff = user?.role === 'staff' || user?.role === 'admin';

  const { data: myData, isLoading } = useQuery({
    queryKey: ['reviews-mine', user?.id ?? null],
    queryFn: fetchMyReviewOrders,
    enabled: Boolean(user?.phoneVerified),
  });

  const orders = myData?.orders ?? [];
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const activeOrder =
    orders.find((o) => o.orderId === selectedOrderId) ?? orders[0] ?? null;
  const activeOrderId = activeOrder?.orderId ?? null;

  const targetSellerId = activeOrder?.sellerId ?? null;
  const { data: sellerReviewsData } = useQuery({
    queryKey: ['seller-reviews', targetSellerId],
    queryFn: () => fetchPublicSellerReviews(targetSellerId!),
    enabled: Boolean(targetSellerId && user?.phoneVerified),
  });

  const [lookupBuyerId, setLookupBuyerId] = useState('');
  const targetBuyerId = lookupBuyerId.trim() || activeOrder?.buyerId || null;

  const { data: privateBuyerData } = useQuery({
    queryKey: ['private-buyer-feedback', targetBuyerId],
    queryFn: () => fetchPrivateBuyerFeedback(targetBuyerId!),
    enabled: Boolean(isStaff && targetBuyerId),
  });

  const { data: adminChallengesData } = useQuery({
    queryKey: ['admin-review-challenges'],
    queryFn: fetchAdminReviewChallenges,
    enabled: Boolean(isStaff),
  });

  const [form, setForm] = useState<ReviewFormState>(INITIAL_FORM_STATE);
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setForm(INITIAL_FORM_STATE);
  }, [activeOrderId]);

  function handleFormChange<K extends keyof ReviewFormState>(key: K, value: ReviewFormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const submitReviewMutation = useMutation({
    mutationFn: () => {
      if (!activeOrder) throw new Error('يرجى اختيار طلب أولاً.');
      if (activeOrder.roleInOrder === 'buyer') {
        return submitOrderReviewApi(activeOrder.orderId, {
          overallRating: form.overallRating,
          accuracyRating: form.accuracyRating,
          conditionRating: form.conditionRating,
          communicationRating: form.communicationRating,
          preparationRating: form.preparationRating,
          commentAr: form.commentAr.trim() || undefined,
        });
      }
      return submitOrderReviewApi(activeOrder.orderId, {
        overallRating: form.overallRating,
        buyerReliabilityTag: form.buyerReliabilityTag,
        subjectiveNoteAr: form.subjectiveNoteAr.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      setForm(INITIAL_FORM_STATE);
      setNotice(
        res.revealState.isRevealed
          ? 'تم إرسال تقييمك وكشف التقييم المتبادل فوراً.'
          : 'تم حفظ تقييمك بنجاح. سيبقى مخفياً حتى يقيّم الطرف الآخر أو تنتهي مهلة 7 أيام.',
      );
      qc.invalidateQueries({ queryKey: ['reviews-mine'] });
      qc.invalidateQueries({ queryKey: ['seller-reviews'] });
      qc.invalidateQueries({ queryKey: ['private-buyer-feedback'] });
    },
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const replyMutation = useMutation({
    mutationFn: (reviewId: string) => postSellerReplyApi(reviewId, form.replyTextAr),
    onSuccess: () => {
      setErrorMsg(null);
      handleFormChange('replyTextAr', '');
      setNotice('تم نشر الرد العام للبائع بنجاح.');
      qc.invalidateQueries({ queryKey: ['reviews-mine'] });
      qc.invalidateQueries({ queryKey: ['seller-reviews'] });
    },
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const challengeMutation = useMutation({
    mutationFn: (reviewId: string) =>
      createReviewChallengeApi(reviewId, {
        category: form.challengeCategory,
        reasonAr: form.challengeReasonAr,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      handleFormChange('challengeReasonAr', '');
      setNotice('تم تسجيل اعتراضك وإحالته للمراجعة الإدارية.');
      qc.invalidateQueries({ queryKey: ['reviews-mine'] });
      qc.invalidateQueries({ queryKey: ['seller-reviews'] });
      qc.invalidateQueries({ queryKey: ['admin-review-challenges'] });
    },
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const resolveChallengeMutation = useMutation({
    mutationFn: (params: { challengeId: string; decision: ReviewChallengeDecision }) =>
      resolveAdminReviewChallengeApi(params.challengeId, {
        decision: params.decision,
        resolutionNoteAr:
          resolutionNotes[params.challengeId]?.trim() || 'تمت المراجعة الإدارية للطلب والتقييم.',
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setNotice('تم حفظ قرار المراجعة الإدارية للاعتراض.');
      qc.invalidateQueries({ queryKey: ['admin-review-challenges'] });
      qc.invalidateQueries({ queryKey: ['seller-reviews'] });
      qc.invalidateQueries({ queryKey: ['reviews-mine'] });
    },
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  if (!user?.phoneVerified) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[#295b42]/30 bg-[#eaf3ee] p-6 space-y-3">
        <div className="flex items-center gap-2 font-bold text-[#295b42]">
          <Lock className="h-5 w-5" aria-hidden="true" />
          <span>التقييمات المتبادلة (مهلة 7 أيام)</span>
        </div>
        <p className="m-0 text-sm text-[#1b211d]">
          يرجى توثيق رقم الهاتف لتقييم الطلبات المكتملة، عرض التقييمات العامة للبائعين، والرد عليها.
        </p>
        <Link
          to="/auth"
          className="inline-block rounded-xl bg-[#295b42] px-4 py-2 text-sm font-semibold text-white no-underline"
        >
          دخول وتوثيق الهاتف
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Star className="h-6 w-6 text-[#295b42]" aria-hidden="true" />
          <h1 className="m-0 text-2xl font-bold text-[#1b211d]">
            التقييمات المتبادلة (نظام التعمية 7 أيام)
          </h1>
        </div>
        <span className="rounded-full border border-[#e4dfd4] bg-[#ffffff] px-3 py-1 text-xs text-[#4c5750]">
          تبقى التقييمات مخفية حتى يقيّم الطرفان أو تمر 7 أيام من التسليم
        </span>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-[#295b42]/30 bg-[#eaf3ee] p-3 text-xs text-[#295b42]">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-[#b4532e]/40 bg-[#fceee8] p-3 text-xs text-(--accent-terracotta)">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 text-lg font-bold text-[#1b211d]">1. اختيار الطلب المكتمل للتقييم</h2>
          <span className="text-xs text-[#4c5750]">
            التبرعات مستثناة تلقائياً حفاظاً على خصوصية المستفيدين
          </span>
        </div>

        {isLoading ? (
          <p className="text-sm text-[#4c5750]">جاري تحميل الطلبات المؤهلة للتقييم...</p>
        ) : orders.length === 0 ? (
          <p className="text-sm text-[#4c5750]">
            لا توجد طلبات مكتملة ومُسلّمة مؤهلة للتقييم حالياً.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {orders.map((ord) => {
              const isSelected = activeOrder?.orderId === ord.orderId;
              return (
                <button
                  key={ord.orderId}
                  type="button"
                  onClick={() => {
                    setSelectedOrderId(ord.orderId);
                    setNotice(null);
                    setErrorMsg(null);
                  }}
                  className={`w-full rounded-xl border p-3.5 text-right transition ${
                    isSelected
                      ? 'border-[#295b42] bg-[#eaf3ee]'
                      : 'border-[#e4dfd4] bg-[#faf8f4] hover:border-[#295b42]/50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#1b211d]">{ord.itemsSummaryAr}</span>
                    <span className="rounded-full bg-[#ffffff] px-2.5 py-0.5 text-[11px] font-semibold text-[#295b42]">
                      {ord.roleInOrder === 'buyer' ? 'دورك: مشتري' : 'دورك: بائع'}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-[#4c5750]">
                    <span>
                      {ord.roleInOrder === 'buyer'
                        ? `البائع: ${ord.sellerDisplayName}`
                        : `المشتري: ${ord.buyerAlias}`}
                    </span>
                    <span>
                      القيمة: <Money agorot={ord.subtotalAgorot} />
                    </span>
                    <span>التسليم: {formatPalestineDateTime(ord.handedOverAt)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                    <span
                      className={`rounded-full px-2 py-0.5 font-semibold ${
                        ord.revealState.isRevealed
                          ? 'bg-[#295b42] text-white'
                          : 'bg-[#f4ede2] text-[#7c5c2b]'
                      }`}
                    >
                      {ord.revealState.isRevealed ? 'تم الكشف' : 'مخفي (تعمية متبادلة)'}
                    </span>
                    <span className="text-[#4c5750]">
                      {ord.myReview
                        ? 'تم إرسال تقييمك'
                        : ord.windowOpen
                          ? 'متاح للتقييم الآن'
                          : 'انتهت مهلة 7 أيام'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {activeOrder && (
          <ReviewSubmissionPanel
            activeOrder={activeOrder}
            form={form}
            onFormChange={handleFormChange}
            isSubmittingReview={submitReviewMutation.isPending}
            onSubmitReview={() => submitReviewMutation.mutate()}
            isSubmittingReply={replyMutation.isPending}
            onSubmitReply={(reviewId) => replyMutation.mutate(reviewId)}
            isSubmittingChallenge={challengeMutation.isPending}
            onSubmitChallenge={(reviewId) => challengeMutation.mutate(reviewId)}
          />
        )}
      </section>

      <PublicSellerReviewsSection sellerReviewsData={sellerReviewsData} />

      <PrivateBuyerAndModerationSection
        activeOrder={activeOrder}
        isStaff={isStaff}
        lookupBuyerId={lookupBuyerId}
        onLookupBuyerIdChange={setLookupBuyerId}
        privateBuyerData={privateBuyerData}
        adminChallenges={adminChallengesData?.items}
        resolutionNotes={resolutionNotes}
        onResolutionNoteChange={(challengeId, note) =>
          setResolutionNotes((prev) => ({ ...prev, [challengeId]: note }))
        }
        isResolvingChallenge={resolveChallengeMutation.isPending}
        onResolveChallenge={(challengeId, decision) =>
          resolveChallengeMutation.mutate({ challengeId, decision })
        }
      />
    </div>
  );
}
