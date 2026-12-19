import { desc, eq, inArray } from 'drizzle-orm';
import { inspectChatMessage } from '../../domain/messaging/contact-filter';
import type {
  ReviewChallengeCategory,
  ReviewChallengeDecision,
  ReviewModerationStatus,
} from '../../domain/reviews/rules';
import { orderReviews, reviewChallenges, reviewReplies } from '../db/review-schema';
import { orders, users } from '../db/schema';
import {
  getDisplayName,
  getNow,
  newId,
  syncOrderRevealState,
  type ReviewServiceContext,
  type ServiceError,
} from './review-helpers';

export function postSellerReviewReply(
  ctx: ReviewServiceContext,
  sellerId: string,
  reviewId: string,
  bodyAr: string,
): ServiceError | { ok: true; reply: typeof reviewReplies.$inferSelect } {
  const now = getNow(ctx);
  const nowIso = now.toISOString();

  const review = ctx.db.select().from(orderReviews).where(eq(orderReviews.id, reviewId)).get();
  if (!review) {
    return { ok: false, status: 404, error: 'التقييم غير موجود.' };
  }
  if (review.reviewerRole !== 'buyer_to_seller' || review.visibility !== 'public_seller') {
    return { ok: false, status: 400, error: 'الرد العام متاح فقط على تقييمات البائع العامة.' };
  }
  if (review.revieweeId !== sellerId) {
    return { ok: false, status: 403, error: 'يمكن للبائع صاحب التقييم فقط إضافة رد عام.' };
  }
  if (review.moderationStatus === 'removed') {
    return { ok: false, status: 409, error: 'لا يمكن الرد على تقييم تمت إزالته إدارياً.' };
  }

  const ord = ctx.db.select().from(orders).where(eq(orders.id, review.orderId)).get();
  if (!ord?.handedOverAt) {
    return { ok: false, status: 400, error: 'بيانات تسليم الطلب غير مكتملة.' };
  }

  const { revealState } = syncOrderRevealState(ctx.db, ord.id, ord.handedOverAt, now);
  if (!revealState.isRevealed) {
    return {
      ok: false,
      status: 409,
      error: 'لا يمكن إضافة رد عام قبل كشف التقييم المتبادل أو انتهاء مهلة 7 أيام.',
    };
  }

  const existing = ctx.db
    .select()
    .from(reviewReplies)
    .where(eq(reviewReplies.reviewId, review.id))
    .get();
  if (existing) {
    return { ok: false, status: 409, error: 'تمت إضافة رد عام مسبقاً على هذا التقييم.' };
  }

  const trimmed = bodyAr.trim();
  const check = inspectChatMessage(trimmed);
  if (!check.allowed) {
    return {
      ok: false,
      status: 400,
      error: check.warningAr ?? 'لا يُسمح بمشاركة وسائل تواصل شخصية في الرد العام.',
      code: 'CONTACT_SHARING_BLOCKED',
      matchedCategory: check.matchedCategory,
    };
  }

  const replyId = newId('rrep');
  ctx.db
    .insert(reviewReplies)
    .values({
      id: replyId,
      reviewId: review.id,
      sellerId,
      bodyAr: trimmed,
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    .run();

  const saved = ctx.db.select().from(reviewReplies).where(eq(reviewReplies.id, replyId)).get()!;
  return { ok: true, reply: saved };
}

export function createReviewChallenge(
  ctx: ReviewServiceContext,
  challengerId: string,
  reviewId: string,
  input: {
    category: ReviewChallengeCategory;
    reasonAr: string;
  },
): ServiceError | { ok: true; challenge: typeof reviewChallenges.$inferSelect } {
  const now = getNow(ctx);
  const nowIso = now.toISOString();

  const review = ctx.db.select().from(orderReviews).where(eq(orderReviews.id, reviewId)).get();
  if (!review) {
    return { ok: false, status: 404, error: 'التقييم غير موجود.' };
  }
  if (review.reviewerRole !== 'buyer_to_seller' || review.visibility !== 'public_seller') {
    return {
      ok: false,
      status: 400,
      error: 'الاعتراض الإداري متاح فقط على تقييمات البائع العامة.',
    };
  }
  if (review.revieweeId !== challengerId) {
    return { ok: false, status: 403, error: 'يمكن لصاحب التقييم فقط تقديم اعتراض إداري.' };
  }
  if (review.moderationStatus === 'removed') {
    return { ok: false, status: 409, error: 'لا يمكن الاعتراض على تقييم تمت إزالته إدارياً.' };
  }

  const ord = ctx.db.select().from(orders).where(eq(orders.id, review.orderId)).get();
  if (!ord?.handedOverAt) {
    return { ok: false, status: 400, error: 'بيانات تسليم الطلب غير مكتملة.' };
  }

  const { revealState } = syncOrderRevealState(ctx.db, ord.id, ord.handedOverAt, now);
  if (!revealState.isRevealed) {
    return {
      ok: false,
      status: 409,
      error: 'لا يمكن الاعتراض على تقييم قبل كشفه للطرفين أو انتهاء مهلة 7 أيام.',
    };
  }

  const existing = ctx.db
    .select()
    .from(reviewChallenges)
    .where(eq(reviewChallenges.reviewId, review.id))
    .get();
  if (existing) {
    return { ok: false, status: 409, error: 'يوجد اعتراض مسجّل مسبقاً على هذا التقييم.' };
  }

  const trimmedReason = input.reasonAr.trim();
  const check = inspectChatMessage(trimmedReason);
  if (!check.allowed) {
    return {
      ok: false,
      status: 400,
      error: check.warningAr ?? 'لا يُسمح بمشاركة وسائل تواصل شخصية في نص الاعتراض.',
      code: 'CONTACT_SHARING_BLOCKED',
      matchedCategory: check.matchedCategory,
    };
  }

  const challengeId = newId('rchl');
  ctx.db
    .insert(reviewChallenges)
    .values({
      id: challengeId,
      reviewId: review.id,
      challengerId,
      category: input.category,
      reasonAr: trimmedReason,
      status: 'open',
      resolutionDecision: null,
      resolutionNoteAr: null,
      resolvedById: null,
      createdAt: nowIso,
      resolvedAt: null,
    })
    .run();

  const saved = ctx.db
    .select()
    .from(reviewChallenges)
    .where(eq(reviewChallenges.id, challengeId))
    .get()!;
  return { ok: true, challenge: saved };
}

export function listAdminReviewChallenges(ctx: ReviewServiceContext) {
  const challenges = ctx.db
    .select()
    .from(reviewChallenges)
    .orderBy(desc(reviewChallenges.createdAt))
    .all();

  if (challenges.length === 0) {
    return { items: [] };
  }

  const reviewIds = challenges.map((c) => c.reviewId);
  const reviews = ctx.db
    .select()
    .from(orderReviews)
    .where(inArray(orderReviews.id, reviewIds))
    .all();
  const reviewMap = new Map(reviews.map((r) => [r.id, r]));

  const userIds = Array.from(
    new Set([
      ...challenges.map((c) => c.challengerId),
      ...reviews.flatMap((r) => [r.reviewerId, r.revieweeId]),
    ]),
  );
  const userRows = ctx.db.select().from(users).where(inArray(users.id, userIds)).all();
  const userMap = new Map(userRows.map((u) => [u.id, u]));

  return {
    items: challenges.map((ch) => {
      const rev = reviewMap.get(ch.reviewId);
      const challenger = userMap.get(ch.challengerId);
      const reviewer = rev ? userMap.get(rev.reviewerId) : undefined;
      return {
        id: ch.id,
        reviewId: ch.reviewId,
        orderId: rev?.orderId ?? '',
        challengerId: ch.challengerId,
        challengerDisplayName: challenger ? getDisplayName(challenger) : 'مستخدم',
        reviewerAlias: reviewer?.aliasName ?? 'مشتري',
        overallRating: rev?.overallRating ?? 0,
        commentAr: rev?.commentAr ?? null,
        reviewModerationStatus: rev?.moderationStatus ?? 'published',
        category: ch.category,
        reasonAr: ch.reasonAr,
        status: ch.status,
        resolutionDecision: ch.resolutionDecision,
        resolutionNoteAr: ch.resolutionNoteAr,
        createdAt: ch.createdAt,
        resolvedAt: ch.resolvedAt,
      };
    }),
  };
}

export function resolveAdminReviewChallenge(
  ctx: ReviewServiceContext,
  staffId: string,
  challengeId: string,
  input: {
    decision: ReviewChallengeDecision;
    resolutionNoteAr: string;
  },
):
  | ServiceError
  | {
      ok: true;
      challenge: typeof reviewChallenges.$inferSelect;
      reviewModerationStatus: ReviewModerationStatus;
    } {
  const nowIso = getNow(ctx).toISOString();
  const challenge = ctx.db
    .select()
    .from(reviewChallenges)
    .where(eq(reviewChallenges.id, challengeId))
    .get();
  if (!challenge) {
    return { ok: false, status: 404, error: 'الاعتراض غير موجود.' };
  }
  if (challenge.status !== 'open') {
    return { ok: false, status: 409, error: 'تم البت في هذا الاعتراض مسبقاً.' };
  }

  const trimmedNote = input.resolutionNoteAr.trim();
  const newChallengeStatus = input.decision === 'uphold_review' ? 'dismissed' : 'upheld';
  const newModerationStatus: ReviewModerationStatus =
    input.decision === 'hide_review'
      ? 'removed'
      : input.decision === 'redact_comment'
        ? 'redacted'
        : 'published';

  ctx.sqlite.transaction(() => {
    ctx.db
      .update(reviewChallenges)
      .set({
        status: newChallengeStatus,
        resolutionDecision: input.decision,
        resolutionNoteAr: trimmedNote,
        resolvedById: staffId,
        resolvedAt: nowIso,
      })
      .where(eq(reviewChallenges.id, challenge.id))
      .run();

    const reviewUpdate: Partial<typeof orderReviews.$inferInsert> = {
      moderationStatus: newModerationStatus,
      moderationNoteAr: trimmedNote,
      updatedAt: nowIso,
    };
    if (input.decision === 'redact_comment') {
      reviewUpdate.commentAr = null;
    }

    ctx.db
      .update(orderReviews)
      .set(reviewUpdate)
      .where(eq(orderReviews.id, challenge.reviewId))
      .run();
  })();

  const updated = ctx.db
    .select()
    .from(reviewChallenges)
    .where(eq(reviewChallenges.id, challenge.id))
    .get()!;

  return {
    ok: true,
    challenge: updated,
    reviewModerationStatus: newModerationStatus,
  };
}
