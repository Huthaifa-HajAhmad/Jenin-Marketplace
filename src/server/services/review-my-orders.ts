import { desc, eq, inArray, or } from 'drizzle-orm';
import { doesTagPenalizeBuyerReliability, isReviewWindowOpen } from '../../domain/reviews/rules';
import { orderReviews, reviewChallenges, reviewReplies } from '../db/review-schema';
import { listings, orderItems, orders, users } from '../db/schema';
import { getDisplayName, getNow, getRefundedOrderIds, isOrderRefunded, syncOrderRevealState, type ReviewServiceContext } from './review-helpers';

export type { ReviewServiceContext } from './review-helpers';
export {
  createReviewChallenge,
  listAdminReviewChallenges,
  postSellerReviewReply,
  resolveAdminReviewChallenge,
} from './review-moderation-service';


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
