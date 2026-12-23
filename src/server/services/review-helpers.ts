import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { and, eq, inArray } from 'drizzle-orm';
import type { SellerChannel } from '../../domain/pricing/fees';
import {
  evaluateBlindRevealState,
  isOrderRefundedForReview,
  type BlindRevealState,
} from '../../domain/reviews/rules';
import type { AppDb } from '../db/connection';
import { orderReviews } from '../db/review-schema';
import { listings, orderItems, orders, refundAllocations, users } from '../db/schema';

export interface ReviewServiceContext {
  db: AppDb;
  sqlite: Database.Database;
  now?: () => Date;
}

export type ServiceError = {
  ok: false;
  status: 400 | 403 | 404 | 409;
  error: string;
  code?: string;
  matchedCategory?: string;
};

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export function getNow(ctx: ReviewServiceContext): Date {
  return (ctx.now ?? (() => new Date()))();
}

export function getDisplayName(
  user: {
    aliasName: string;
    shopName: string | null;
    isApprovedMerchant: boolean;
  },
  channel?: SellerChannel,
): string {
  if (channel === 'personal') {
    return user.aliasName;
  }
  if (user.isApprovedMerchant && user.shopName) {
    return user.shopName;
  }
  return user.aliasName;
}

export function orderHasDonationItems(db: AppDb, orderId: string): boolean {
  const rows = db
    .select({ listingType: listings.listingType })
    .from(orderItems)
    .innerJoin(listings, eq(orderItems.listingId, listings.id))
    .where(eq(orderItems.orderId, orderId))
    .all();
  return rows.some((row) => row.listingType === 'donation');
}

export function isPublicSellerAccount(db: AppDb, user: typeof users.$inferSelect): boolean {
  if (user.isApprovedMerchant || user.completedSalesCount > 0) {
    return true;
  }
  const hasSaleListing = db
    .select({ id: listings.id })
    .from(listings)
    .where(and(eq(listings.sellerId, user.id), eq(listings.listingType, 'sale')))
    .limit(1)
    .get();
  if (hasSaleListing) return true;

  const hasSellerOrder = db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.sellerId, user.id))
    .limit(1)
    .get();
  return Boolean(hasSellerOrder);
}

export function getRefundedOrderIds(db: AppDb, orderIds: string[]): Set<string> {
  if (orderIds.length === 0) return new Set();
  const rows = db
    .select({ orderId: refundAllocations.orderId })
    .from(refundAllocations)
    .where(inArray(refundAllocations.orderId, orderIds))
    .all();
  return new Set(rows.map((r) => r.orderId));
}

export function isOrderRefunded(
  order: Pick<typeof orders.$inferSelect, 'id' | 'paymentStatus' | 'custodyStatus' | 'refundedAt'>,
  refundedOrderIds: Set<string>,
): boolean {
  return isOrderRefundedForReview({
    paymentStatus: order.paymentStatus,
    custodyStatus: order.custodyStatus,
    refundedAt: order.refundedAt,
    hasRefundAllocations: refundedOrderIds.has(order.id),
  });
}

export function syncOrderRevealState(
  db: AppDb,
  orderId: string,
  handedOverAt: string,
  now: Date,
): {
  revealState: BlindRevealState;
  buyerReview: typeof orderReviews.$inferSelect | null;
  sellerReview: typeof orderReviews.$inferSelect | null;
} {
  const reviews = db
    .select()
    .from(orderReviews)
    .where(eq(orderReviews.orderId, orderId))
    .all();

  const buyerReview = reviews.find((r) => r.reviewerRole === 'buyer_to_seller') ?? null;
  const sellerReview = reviews.find((r) => r.reviewerRole === 'seller_to_buyer') ?? null;

  const revealState = evaluateBlindRevealState({
    handedOverAtIso: handedOverAt,
    buyerSubmittedAtIso: buyerReview?.createdAt ?? null,
    sellerSubmittedAtIso: sellerReview?.createdAt ?? null,
    now,
  });

  if (revealState.isRevealed && revealState.revealedAtIso) {
    const nowIso = now.toISOString();
    for (const r of reviews) {
      if (!r.revealedAt) {
        db.update(orderReviews)
          .set({ revealedAt: revealState.revealedAtIso, updatedAt: nowIso })
          .where(eq(orderReviews.id, r.id))
          .run();
        r.revealedAt = revealState.revealedAtIso;
      }
    }
  }

  return { revealState, buyerReview, sellerReview };
}
