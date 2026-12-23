import { and, desc, eq, inArray } from 'drizzle-orm';
import type { SellerChannel } from '../../domain/pricing/fees';
import { computeSellerRatingSummary, doesTagPenalizeBuyerReliability, type BuyerReliabilityTag, type ReviewModerationStatus, type SellerRatingSummary } from '../../domain/reviews/rules';
import { orderReviews, reviewReplies } from '../db/review-schema';
import { orders, users } from '../db/schema';
import { getDisplayName, getNow, getRefundedOrderIds, isOrderRefunded, isPublicSellerAccount, orderHasDonationItems, syncOrderRevealState, type ReviewServiceContext, type ServiceError } from './review-helpers';

export type { ReviewServiceContext } from './review-helpers';
export {
  createReviewChallenge,
  listAdminReviewChallenges,
  postSellerReviewReply,
  resolveAdminReviewChallenge,
} from './review-moderation-service';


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
