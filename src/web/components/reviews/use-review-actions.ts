import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BuyerReliabilityTag, ReviewChallengeCategory } from '@domain/reviews/rules';
import {
  createReviewChallengeApi,
  postSellerReplyApi,
  submitOrderReviewApi,
  type MyReviewOrderDto,
} from '@web/lib/review-api';
import { useActionFeedback } from '@web/lib/use-action-feedback';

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

export type ReviewFormChange = <K extends keyof ReviewFormState>(key: K, value: ReviewFormState[K]) => void;

const INITIAL_FORM_STATE: ReviewFormState = {
  overallRating: 0,
  accuracyRating: 0,
  conditionRating: 0,
  communicationRating: 0,
  preparationRating: 0,
  commentAr: '',
  buyerReliabilityTag: 'reliable_pickup',
  subjectiveNoteAr: '',
  replyTextAr: '',
  challengeCategory: 'inaccurate_claim',
  challengeReasonAr: '',
};

/** A buyer rates the seller on five points; a seller rates the buyer privately. */
function submitReview(activeOrder: MyReviewOrderDto | null, form: ReviewFormState) {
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
}

/** Reloads the listed query groups after a change. */
function useInvalidate() {
  const qc = useQueryClient();
  return (...roots: string[]) => {
    for (const root of roots) void qc.invalidateQueries({ queryKey: [root] });
  };
}

/** The review form plus the seller's reply and challenge, all on the open order. */
function useOrderReviewMutations(activeOrder: MyReviewOrderDto | null) {
  const invalidate = useInvalidate();
  const feedback = useActionFeedback();
  const [form, setForm] = useState<ReviewFormState>(INITIAL_FORM_STATE);
  const onFormChange: ReviewFormChange = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const onError = (err: Error) => feedback.fail(err.message);

  const submit = useMutation({
    mutationFn: () => submitReview(activeOrder, form),
    onSuccess: (res) => {
      setForm(INITIAL_FORM_STATE);
      feedback.succeed(
        res.revealState.isRevealed
          ? 'تم إرسال تقييمك وكشف التقييم المتبادل فوراً.'
          : 'تم حفظ تقييمك بنجاح. سيبقى مخفياً حتى يقيّم الطرف الآخر أو تنتهي مهلة 7 أيام.',
      );
      invalidate('reviews-mine', 'seller-reviews', 'private-buyer-feedback');
    },
    onError,
  });
  const reply = useMutation({
    mutationFn: (reviewId: string) => postSellerReplyApi(reviewId, form.replyTextAr),
    onSuccess: () => {
      onFormChange('replyTextAr', '');
      feedback.succeed('تم نشر الرد العام للبائع بنجاح.');
      invalidate('reviews-mine', 'seller-reviews');
    },
    onError,
  });
  const challenge = useMutation({
    mutationFn: (reviewId: string) =>
      createReviewChallengeApi(reviewId, { category: form.challengeCategory, reasonAr: form.challengeReasonAr }),
    onSuccess: () => {
      onFormChange('challengeReasonAr', '');
      feedback.succeed('تم تسجيل اعتراضك وإحالته للمراجعة الإدارية.');
      invalidate('reviews-mine', 'seller-reviews', 'admin-review-challenges');
    },
    onError,
  });
  return { feedback, form, setForm, onFormChange, submit, reply, challenge, invalidate };
}

/** Every action on the reviews page, with one shared success or error line. */
export function useReviewActions(activeOrder: MyReviewOrderDto | null) {
  const order = useOrderReviewMutations(activeOrder);
  const { setForm } = order;
  const activeOrderId = activeOrder?.orderId ?? null;

  useEffect(() => {
    setForm(INITIAL_FORM_STATE);
  }, [activeOrderId, setForm]);

  return order;
}

export type ReviewActions = ReturnType<typeof useReviewActions>;
