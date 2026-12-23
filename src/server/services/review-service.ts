import { and, desc, eq, inArray, or } from 'drizzle-orm';
import type { SellerChannel } from '../../domain/pricing/fees';
import { inspectChatMessage } from '../../domain/messaging/contact-filter';
import {
  computeReviewWindowExpiresAt,
  computeSellerRatingSummary,
  doesTagPenalizeBuyerReliability,
  isReviewWindowOpen,
  type BlindRevealState,
  type BuyerReliabilityTag,
  type ReviewModerationStatus,
  type ReviewerRole,
  type SellerRatingSummary,
} from '../../domain/reviews/rules';
import { orderReviews, reviewChallenges, reviewReplies } from '../db/review-schema';
import { listings, orderItems, orders, users } from '../db/schema';
import {
  getDisplayName,
  getNow,
  getRefundedOrderIds,
  isOrderRefunded,
  isPublicSellerAccount,
  newId,
  orderHasDonationItems,
  syncOrderRevealState,
  type ReviewServiceContext,
  type ServiceError,
} from './review-helpers';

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

export function getPublicSellerReviews(
  ctx: ReviewServiceContext,
  sellerId: string,
  channel?: SellerChannel,
):
  | ServiceError
  | {
      ok: true;
      seller: {
        id: string;
        displayName: string;
        area: string;
        isVerifiedMerchant: boolean;
        completedSalesCount: number;
      };
      summary: SellerRatingSummary;
      reviews: Array<{
        id: string;
        reviewerAlias: string;
        overallRating: number;
        accuracyRating: number | null;
        conditionRating: number | null;
        communicationRating: number | null;
        preparationRating: number | null;
        commentAr: string | null;
        moderationStatus: ReviewModerationStatus;
        createdAt: string;
        revealedAt: string;
        reply: { id: string; bodyAr: string; createdAt: string } | null;
      }>;
    } {
  const now = getNow(ctx);
  const seller = ctx.db.select().from(users).where(eq(users.id, sellerId)).get();
  if (!seller || !isPublicSellerAccount(ctx.db, seller)) {
    return { ok: false, status: 404, error: 'حساب البائع غير موجود.' };
  }

  const isPersonalChannel = channel === 'personal';
  const sellerProfile = {
    id: seller.id,
    displayName: getDisplayName(seller, channel),
    area: seller.area,
    isVerifiedMerchant: isPersonalChannel ? false : seller.isApprovedMerchant,
    completedSalesCount: seller.completedSalesCount,
  };

  const candidateReviews = ctx.db
    .select()
    .from(orderReviews)
    .where(
      and(
        eq(orderReviews.revieweeId, sellerId),
        eq(orderReviews.reviewerRole, 'buyer_to_seller'),
        eq(orderReviews.visibility, 'public_seller'),
      ),
    )
    .orderBy(desc(orderReviews.createdAt))
    .all();

  if (candidateReviews.length === 0) {
    return {
      ok: true,
      seller: sellerProfile,
      summary: computeSellerRatingSummary([]),
      reviews: [],
    };
  }

  const orderIds = Array.from(new Set(candidateReviews.map((r) => r.orderId)));
  const orderMap = new Map(
    ctx.db.select().from(orders).where(inArray(orders.id, orderIds)).all().map((o) => [o.id, o]),
  );

  const reviewerIds = Array.from(new Set(candidateReviews.map((r) => r.reviewerId)));
  const reviewerMap = new Map(
    ctx.db.select().from(users).where(inArray(users.id, reviewerIds)).all().map((u) => [u.id, u]),
  );

  const reviewIds = candidateReviews.map((r) => r.id);
  const replyMap = new Map(
    ctx.db
      .select()
      .from(reviewReplies)
      .where(inArray(reviewReplies.reviewId, reviewIds))
      .all()
      .map((r) => [r.reviewId, r]),
  );

  const visibleReviews = [];
  for (const rev of candidateReviews) {
    if (rev.moderationStatus === 'removed') continue;
    const ord = orderMap.get(rev.orderId);
    if (!ord || !ord.handedOverAt) continue;
    if (channel && ord.sellerChannel !== channel) continue;
    if (orderHasDonationItems(ctx.db, ord.id)) continue;

    const { revealState } = syncOrderRevealState(ctx.db, ord.id, ord.handedOverAt, now);
    if (!revealState.isRevealed || !revealState.revealedAtIso) continue;

    const reviewer = reviewerMap.get(rev.reviewerId);
    const reply = replyMap.get(rev.id) ?? null;

    visibleReviews.push({
      id: rev.id,
      reviewerAlias: reviewer?.aliasName ?? 'مشتري موثّق',
      overallRating: rev.overallRating,
      accuracyRating: rev.accuracyRating,
      conditionRating: rev.conditionRating,
      communicationRating: rev.communicationRating,
      preparationRating: rev.preparationRating,
      commentAr: rev.moderationStatus === 'redacted' ? null : rev.commentAr,
      moderationStatus: rev.moderationStatus,
      createdAt: rev.createdAt,
      revealedAt: rev.revealedAt ?? revealState.revealedAtIso,
      reply: reply ? { id: reply.id, bodyAr: reply.bodyAr, createdAt: reply.createdAt } : null,
    });
  }

  return {
    ok: true,
    seller: sellerProfile,
    summary: computeSellerRatingSummary(visibleReviews),
    reviews: visibleReviews,
  };
}

export function getPrivateBuyerFeedback(
  ctx: ReviewServiceContext,
  buyerId: string,
):
  | ServiceError
  | {
      ok: true;
      buyer: { id: string; aliasName: string; area: string };
      documentedReliability: {
        totalReviews: number;
        reliablePickupCount: number;
        punctualCommunicationCount: number;
        latePickupCount: number;
        unjustifiedRefusalCount: number;
        justifiedReturnCount: number;
        penalizedIncidentCount: number;
        records: Array<{
          id: string;
          orderId: string;
          sellerAlias: string;
          buyerReliabilityTag: BuyerReliabilityTag | null;
          countsAgainstReliability: boolean;
          revealedAt: string;
          createdAt: string;
        }>;
      };
      subjectiveFeedback: Array<{
        id: string;
        orderId: string;
        sellerAlias: string;
        overallRating: number;
        subjectiveNoteAr: string | null;
        revealedAt: string;
        createdAt: string;
      }>;
    } {
  const now = getNow(ctx);
  const buyer = ctx.db.select().from(users).where(eq(users.id, buyerId)).get();
  if (!buyer) {
    return { ok: false, status: 404, error: 'حساب المشتري غير موجود.' };
  }

  const rows = ctx.db
    .select()
    .from(orderReviews)
    .where(
      and(
        eq(orderReviews.revieweeId, buyerId),
        eq(orderReviews.reviewerRole, 'seller_to_buyer'),
        eq(orderReviews.visibility, 'private_internal'),
      ),
    )
    .orderBy(desc(orderReviews.createdAt))
    .all();

  const orderIds = Array.from(new Set(rows.map((r) => r.orderId)));
  const orderMap = new Map(
    (orderIds.length > 0
      ? ctx.db.select().from(orders).where(inArray(orders.id, orderIds)).all()
      : []
    ).map((o) => [o.id, o]),
  );
  const refundedOrderIds = getRefundedOrderIds(ctx.db, orderIds);

  const sellerIds = Array.from(new Set(rows.map((r) => r.reviewerId)));
  const sellerMap = new Map(
    (sellerIds.length > 0
      ? ctx.db.select().from(users).where(inArray(users.id, sellerIds)).all()
      : []
    ).map((u) => [u.id, u]),
  );

  let reliablePickupCount = 0;
  let punctualCommunicationCount = 0;
  let latePickupCount = 0;
  let unjustifiedRefusalCount = 0;
  let justifiedReturnCount = 0;
  let penalizedIncidentCount = 0;

  const reliabilityRecords = [];
  const subjectiveFeedback = [];

  for (const r of rows) {
    if (r.moderationStatus === 'removed') continue;
    const ord = orderMap.get(r.orderId);
    if (!ord || !ord.handedOverAt) continue;
    if (orderHasDonationItems(ctx.db, ord.id)) continue;

    const { revealState } = syncOrderRevealState(ctx.db, ord.id, ord.handedOverAt, now);
    if (!revealState.isRevealed || !revealState.revealedAtIso) continue;

    const orderWasRefunded = isOrderRefunded(ord, refundedOrderIds);
    const effectiveCountsAgainstReliability = doesTagPenalizeBuyerReliability(
      r.buyerReliabilityTag,
      orderWasRefunded,
    );

    if (r.buyerReliabilityTag === 'reliable_pickup') reliablePickupCount += 1;
    if (r.buyerReliabilityTag === 'punctual_communication') punctualCommunicationCount += 1;
    if (r.buyerReliabilityTag === 'late_pickup' && effectiveCountsAgainstReliability) {
      latePickupCount += 1;
    }
    if (r.buyerReliabilityTag === 'unjustified_refusal' && effectiveCountsAgainstReliability) {
      unjustifiedRefusalCount += 1;
    }
    if (r.buyerReliabilityTag === 'justified_return') justifiedReturnCount += 1;
    if (effectiveCountsAgainstReliability) penalizedIncidentCount += 1;

    const seller = sellerMap.get(r.reviewerId);
    const sellerAlias = seller ? getDisplayName(seller) : 'بائع';
    const revealedAt = r.revealedAt ?? revealState.revealedAtIso;

    reliabilityRecords.push({
      id: r.id,
      orderId: r.orderId,
      sellerAlias,
      buyerReliabilityTag: r.buyerReliabilityTag,
      countsAgainstReliability: effectiveCountsAgainstReliability,
      revealedAt,
      createdAt: r.createdAt,
    });

    subjectiveFeedback.push({
      id: r.id,
      orderId: r.orderId,
      sellerAlias,
      overallRating: r.overallRating,
      subjectiveNoteAr: r.moderationStatus === 'redacted' ? null : r.subjectiveNoteAr,
      revealedAt,
      createdAt: r.createdAt,
    });
  }

  return {
    ok: true,
    buyer: { id: buyer.id, aliasName: buyer.aliasName, area: buyer.area },
    documentedReliability: {
      totalReviews: reliabilityRecords.length,
      reliablePickupCount,
      punctualCommunicationCount,
      latePickupCount,
      unjustifiedRefusalCount,
      justifiedReturnCount,
      penalizedIncidentCount,
      records: reliabilityRecords,
    },
    subjectiveFeedback,
  };
}

export function listMyReviewOrders(
  ctx: ReviewServiceContext,
  userId: string,
  userRole: 'user' | 'staff' | 'admin',
) {
  const now = getNow(ctx);
  const isStaff = userRole === 'staff' || userRole === 'admin';
  const myOrders = ctx.db
    .select()
    .from(orders)
    .where(or(eq(orders.buyerId, userId), eq(orders.sellerId, userId)))
    .orderBy(desc(orders.handedOverAt), desc(orders.createdAt))
    .all()
    .filter((o) => o.status === 'completed' && Boolean(o.handedOverAt));

  if (myOrders.length === 0) {
    return { orders: [], isStaff };
  }

  const orderIds = myOrders.map((o) => o.id);
  const refundedOrderIds = getRefundedOrderIds(ctx.db, orderIds);
  const items = ctx.db
    .select({
      orderId: orderItems.orderId,
      titleArSnapshot: orderItems.titleArSnapshot,
      quantity: orderItems.quantity,
      listingType: listings.listingType,
    })
    .from(orderItems)
    .innerJoin(listings, eq(orderItems.listingId, listings.id))
    .where(inArray(orderItems.orderId, orderIds))
    .all();

  const userIds = Array.from(new Set(myOrders.flatMap((o) => [o.buyerId, o.sellerId])));
  const userMap = new Map(
    ctx.db.select().from(users).where(inArray(users.id, userIds)).all().map((u) => [u.id, u]),
  );

  const allReviews = ctx.db
    .select()
    .from(orderReviews)
    .where(inArray(orderReviews.orderId, orderIds))
    .all();
  const reviewIds = allReviews.map((r) => r.id);

  const replyMap = new Map(
    (reviewIds.length > 0
      ? ctx.db.select().from(reviewReplies).where(inArray(reviewReplies.reviewId, reviewIds)).all()
      : []
    ).map((r) => [r.reviewId, r]),
  );

  const challengeMap = new Map(
    (reviewIds.length > 0
      ? ctx.db
          .select()
          .from(reviewChallenges)
          .where(inArray(reviewChallenges.reviewId, reviewIds))
          .all()
      : []
    ).map((c) => [c.reviewId, c]),
  );

  const result = [];
  for (const ord of myOrders) {
    const ordItems = items.filter((it) => it.orderId === ord.id);
    if (ordItems.some((it) => it.listingType === 'donation')) continue;

    const handedOverAt = ord.handedOverAt!;
    const { revealState, buyerReview, sellerReview } = syncOrderRevealState(
      ctx.db,
      ord.id,
      handedOverAt,
      now,
    );
    const windowOpen = isReviewWindowOpen(handedOverAt, now);
    const roleInOrder: 'buyer' | 'seller' = ord.buyerId === userId ? 'buyer' : 'seller';
    const sellerUser = userMap.get(ord.sellerId);
    const buyerUser = userMap.get(ord.buyerId);

    const myReviewRow = roleInOrder === 'buyer' ? buyerReview : sellerReview;
    const otherReviewRow = roleInOrder === 'buyer' ? sellerReview : buyerReview;

    const reply = buyerReview ? replyMap.get(buyerReview.id) ?? null : null;
    const challenge = buyerReview ? challengeMap.get(buyerReview.id) ?? null : null;
    const orderWasRefunded = isOrderRefunded(ord, refundedOrderIds);

    const publicSellerReview =
      buyerReview && revealState.isRevealed && buyerReview.moderationStatus !== 'removed'
        ? {
            id: buyerReview.id,
            overallRating: buyerReview.overallRating,
            accuracyRating: buyerReview.accuracyRating,
            conditionRating: buyerReview.conditionRating,
            communicationRating: buyerReview.communicationRating,
            preparationRating: buyerReview.preparationRating,
            commentAr: buyerReview.moderationStatus === 'redacted' ? null : buyerReview.commentAr,
            moderationStatus: buyerReview.moderationStatus,
            createdAt: buyerReview.createdAt,
            revealedAt: buyerReview.revealedAt ?? revealState.revealedAtIso,
            reply: reply
              ? { id: reply.id, bodyAr: reply.bodyAr, createdAt: reply.createdAt }
              : null,
            challenge: challenge
              ? {
                  id: challenge.id,
                  category: challenge.category,
                  reasonAr: challenge.reasonAr,
                  status: challenge.status,
                  resolutionDecision: challenge.resolutionDecision,
                  createdAt: challenge.createdAt,
                  resolvedAt: challenge.resolvedAt,
                }
              : null,
          }
        : null;

    const visibleMyReview =
      myReviewRow && myReviewRow.moderationStatus !== 'removed'
        ? {
            id: myReviewRow.id,
            reviewerRole: myReviewRow.reviewerRole,
            visibility: myReviewRow.visibility,
            overallRating: myReviewRow.overallRating,
            accuracyRating: myReviewRow.accuracyRating,
            conditionRating: myReviewRow.conditionRating,
            communicationRating: myReviewRow.communicationRating,
            preparationRating: myReviewRow.preparationRating,
            commentAr:
              myReviewRow.moderationStatus === 'redacted' ? null : myReviewRow.commentAr,
            buyerReliabilityTag: myReviewRow.buyerReliabilityTag,
            subjectiveNoteAr:
              myReviewRow.moderationStatus === 'redacted' ? null : myReviewRow.subjectiveNoteAr,
            countsAgainstReliability:
              myReviewRow.reviewerRole === 'seller_to_buyer'
                ? doesTagPenalizeBuyerReliability(myReviewRow.buyerReliabilityTag, orderWasRefunded)
                : false,
            createdAt: myReviewRow.createdAt,
            revealedAt: myReviewRow.revealedAt,
          }
        : null;

    result.push({
      orderId: ord.id,
      roleInOrder,
      ...(isStaff ? { buyerId: ord.buyerId } : {}),
      buyerAlias: buyerUser?.aliasName ?? 'مشتري',
      sellerId: ord.sellerId,
      sellerDisplayName: sellerUser ? getDisplayName(sellerUser) : 'بائع',
      sellerChannel: ord.sellerChannel,
      subtotalAgorot: ord.subtotalAgorot,
      paymentStatus: ord.paymentStatus,
      handedOverAt,
      windowExpiresAt: revealState.windowExpiresAtIso,
      windowOpen,
      itemsSummaryAr:
        ordItems.map((it) => `${it.titleArSnapshot} (×${it.quantity})`).join('، ') || 'طلب ملابس',
      revealState,
      ...(revealState.isRevealed ? { counterpartySubmitted: Boolean(otherReviewRow) } : {}),
      myReview: visibleMyReview,
      publicSellerReview,
      canSubmitReview: windowOpen && !myReviewRow,
      canReply:
        roleInOrder === 'seller' &&
        Boolean(publicSellerReview) &&
        !reply,
      canChallenge:
        roleInOrder === 'seller' &&
        Boolean(publicSellerReview) &&
        !challenge,
    });
  }

  return { orders: result, isStaff };
}
