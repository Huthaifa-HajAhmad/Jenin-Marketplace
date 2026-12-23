import { and, eq } from 'drizzle-orm';
import { inspectChatMessage } from '../../domain/messaging/contact-filter';
import { computeReviewWindowExpiresAt, doesTagPenalizeBuyerReliability, isReviewWindowOpen, type BlindRevealState, type BuyerReliabilityTag, type ReviewerRole } from '../../domain/reviews/rules';
import { orderReviews } from '../db/review-schema';
import { orders } from '../db/schema';
import { getNow, getRefundedOrderIds, isOrderRefunded, newId, orderHasDonationItems, syncOrderRevealState, type ReviewServiceContext, type ServiceError } from './review-helpers';

export type { ReviewServiceContext } from './review-helpers';
export {
  createReviewChallenge,
  listAdminReviewChallenges,
  postSellerReviewReply,
  resolveAdminReviewChallenge,
} from './review-moderation-service';


export interface SubmitReviewInput {
  overallRating: number;
  accuracyRating?: number;
  conditionRating?: number;
  communicationRating?: number;
  preparationRating?: number;
  commentAr?: string;
  buyerReliabilityTag?: BuyerReliabilityTag;
  subjectiveNoteAr?: string;
}

export interface SubmittedReviewDto {
  id: string;
  orderId: string;
  reviewerRole: ReviewerRole;
  visibility: 'public_seller' | 'private_internal';
  overallRating: number;
  accuracyRating: number | null;
  conditionRating: number | null;
  communicationRating: number | null;
  preparationRating: number | null;
  commentAr: string | null;
  buyerReliabilityTag: BuyerReliabilityTag | null;
  subjectiveNoteAr: string | null;
  countsAgainstReliability: boolean;
  windowExpiresAt: string;
  revealedAt: string | null;
  createdAt: string;
}

function validateReviewPayload(
  reviewerRole: ReviewerRole,
  input: SubmitReviewInput,
  trimmedComment: string | null,
  trimmedSubjective: string | null,
): ServiceError | null {
  if (reviewerRole === 'buyer_to_seller') {
    if (
      input.accuracyRating === undefined ||
      input.conditionRating === undefined ||
      input.communicationRating === undefined ||
      input.preparationRating === undefined
    ) {
      return {
        ok: false,
        status: 400,
        error: 'يرجى تقييم جميع المعايير: دقة الوصف، حالة القطعة، التواصل، والتجهيز.',
      };
    }
    if (trimmedComment) {
      const check = inspectChatMessage(trimmedComment);
      if (!check.allowed) {
        return {
          ok: false,
          status: 400,
          error: check.warningAr ?? 'لا يُسمح بمشاركة وسائل تواصل شخصية في التقييم.',
          code: 'CONTACT_SHARING_BLOCKED',
          matchedCategory: check.matchedCategory,
        };
      }
    }
    return null;
  }

  if (!input.buyerReliabilityTag) {
    return {
      ok: false,
      status: 400,
      error: 'يرجى تحديد مؤشر الموثوقية الموثّق للمشتري.',
    };
  }
  if (trimmedSubjective) {
    const check = inspectChatMessage(trimmedSubjective);
    if (!check.allowed) {
      return {
        ok: false,
        status: 400,
        error: check.warningAr ?? 'لا يُسمح بمشاركة وسائل تواصل شخصية في الملاحظة الداخلية.',
        code: 'CONTACT_SHARING_BLOCKED',
        matchedCategory: check.matchedCategory,
      };
    }
  }
  return null;
}

export function submitOrderReview(
  ctx: ReviewServiceContext,
  userId: string,
  orderId: string,
  input: SubmitReviewInput,
): ServiceError | { ok: true; review: SubmittedReviewDto; revealState: BlindRevealState } {
  const now = getNow(ctx);
  const nowIso = now.toISOString();

  const order = ctx.db.select().from(orders).where(eq(orders.id, orderId)).get();
  if (!order) {
    return { ok: false, status: 404, error: 'الطلب غير موجود.' };
  }

  let reviewerRole: ReviewerRole;
  let revieweeId: string;
  let visibility: 'public_seller' | 'private_internal';

  if (order.buyerId === userId) {
    reviewerRole = 'buyer_to_seller';
    revieweeId = order.sellerId;
    visibility = 'public_seller';
  } else if (order.sellerId === userId) {
    reviewerRole = 'seller_to_buyer';
    revieweeId = order.buyerId;
    visibility = 'private_internal';
  } else {
    return { ok: false, status: 403, error: 'لا يمكنك تقييم طلب لا يخصك.' };
  }

  if (order.status !== 'completed' || !order.handedOverAt) {
    return {
      ok: false,
      status: 400,
      error: 'التقييم متاح فقط للطلبات المكتملة التي تم تسليمها فعلياً.',
    };
  }
  if (orderHasDonationItems(ctx.db, order.id)) {
    return {
      ok: false,
      status: 400,
      error: 'التبرعات مستثناة من نظام التقييمات حفاظاً على الخصوصية.',
    };
  }
  if (!isReviewWindowOpen(order.handedOverAt, now)) {
    return {
      ok: false,
      status: 409,
      error: 'انتهت مهلة التقييم (7 أيام من تاريخ التسليم).',
    };
  }

  const existing = ctx.db
    .select()
    .from(orderReviews)
    .where(and(eq(orderReviews.orderId, order.id), eq(orderReviews.reviewerRole, reviewerRole)))
    .get();
  if (existing) {
    return { ok: false, status: 409, error: 'لقد قمت بتقييم هذا الطلب مسبقاً.' };
  }

  const trimmedComment = input.commentAr?.trim() || null;
  const trimmedSubjective = input.subjectiveNoteAr?.trim() || null;
  const payloadErr = validateReviewPayload(reviewerRole, input, trimmedComment, trimmedSubjective);
  if (payloadErr) return payloadErr;

  const windowExpiresAt = computeReviewWindowExpiresAt(order.handedOverAt);
  const refundedOrderIds = getRefundedOrderIds(ctx.db, [order.id]);
  const orderWasRefunded = isOrderRefunded(order, refundedOrderIds);
  const countsAgainstReliability =
    reviewerRole === 'seller_to_buyer'
      ? doesTagPenalizeBuyerReliability(input.buyerReliabilityTag, orderWasRefunded)
      : false;

  const reviewId = newId('rev');
  const txResult = ctx.sqlite.transaction(() => {
    const row: typeof orderReviews.$inferInsert = {
      id: reviewId,
      orderId: order.id,
      reviewerId: userId,
      revieweeId,
      reviewerRole,
      visibility,
      overallRating: input.overallRating,
      accuracyRating: reviewerRole === 'buyer_to_seller' ? input.accuracyRating ?? null : null,
      conditionRating: reviewerRole === 'buyer_to_seller' ? input.conditionRating ?? null : null,
      communicationRating:
        reviewerRole === 'buyer_to_seller' ? input.communicationRating ?? null : null,
      preparationRating: reviewerRole === 'buyer_to_seller' ? input.preparationRating ?? null : null,
      commentAr: reviewerRole === 'buyer_to_seller' ? trimmedComment : null,
      buyerReliabilityTag:
        reviewerRole === 'seller_to_buyer' ? input.buyerReliabilityTag ?? null : null,
      subjectiveNoteAr: reviewerRole === 'seller_to_buyer' ? trimmedSubjective : null,
      countsAgainstReliability,
      windowExpiresAt,
      revealedAt: null,
      moderationStatus: 'published',
      moderationNoteAr: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    ctx.db.insert(orderReviews).values(row).run();
    const synced = syncOrderRevealState(ctx.db, order.id, order.handedOverAt!, now);
    const saved = ctx.db.select().from(orderReviews).where(eq(orderReviews.id, reviewId)).get()!;
    return { saved, revealState: synced.revealState };
  })();

  const s = txResult.saved;
  return {
    ok: true,
    review: {
      id: s.id,
      orderId: s.orderId,
      reviewerRole: s.reviewerRole,
      visibility: s.visibility,
      overallRating: s.overallRating,
      accuracyRating: s.accuracyRating,
      conditionRating: s.conditionRating,
      communicationRating: s.communicationRating,
      preparationRating: s.preparationRating,
      commentAr: s.commentAr,
      buyerReliabilityTag: s.buyerReliabilityTag,
      subjectiveNoteAr: s.subjectiveNoteAr,
      countsAgainstReliability: s.countsAgainstReliability,
      windowExpiresAt: s.windowExpiresAt,
      revealedAt: s.revealedAt,
      createdAt: s.createdAt,
    },
    revealState: txResult.revealState,
  };
}
