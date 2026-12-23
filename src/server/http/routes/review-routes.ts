import type { Hono } from 'hono';
import { z } from 'zod';
import { wholeNumber } from '../../../shared/contracts/zod3-behaviour';
import {
  createReviewChallenge,
  getPrivateBuyerFeedback,
  getPublicSellerReviews,
  listAdminReviewChallenges,
  listMyReviewOrders,
  postSellerReviewReply,
  resolveAdminReviewChallenge,
  submitOrderReview,
} from '../../services/review-service';
import { requireStaff, requireVerifiedPhone, type AppDependencies } from '../context';

const ratingField = wholeNumber().min(1, 'التقييم بين 1 و 5').max(5, 'التقييم بين 1 و 5');

const submitReviewSchema = z.object({
  overallRating: ratingField,
  accuracyRating: ratingField.optional(),
  conditionRating: ratingField.optional(),
  communicationRating: ratingField.optional(),
  preparationRating: ratingField.optional(),
  commentAr: z.string().max(1000, 'التعليق طويل جداً').optional(),
  buyerReliabilityTag: z
    .enum([
      'reliable_pickup',
      'punctual_communication',
      'late_pickup',
      'unjustified_refusal',
      'justified_return',
    ])
    .optional(),
  subjectiveNoteAr: z.string().max(1000, 'الملاحظة طويلة جداً').optional(),
});

const replySchema = z.object({
  bodyAr: z.string().trim().min(2, 'يرجى كتابة رد واضح').max(1000, 'الرد طويل جداً'),
});

const challengeSchema = z.object({
  category: z.enum(['inaccurate_claim', 'contact_info', 'abusive_language', 'retaliatory', 'other']),
  reasonAr: z.string().trim().min(5, 'يرجى توضيح سبب الاعتراض').max(1000, 'سبب الاعتراض طويل جداً'),
});

const resolveChallengeSchema = z.object({
  decision: z.enum(['uphold_review', 'hide_review', 'redact_comment']),
  resolutionNoteAr: z
    .string()
    .trim()
    .min(3, 'يرجى كتابة ملاحظة قرار المراجعة')
    .max(1000, 'ملاحظة القرار طويلة جداً'),
});

export function registerReviewRoutes(app: Hono, deps: AppDependencies): void {
  app.get('/api/reviews/mine', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const data = listMyReviewOrders(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      userOrRes.role,
    );
    return c.json(data);
  });

  app.post('/api/orders/:orderId/reviews', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = submitReviewSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات التقييم غير صالحة.' }, 400);
    }

    const res = submitOrderReview(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      c.req.param('orderId'),
      parsed.data,
    );
    if (!res.ok) {
      return c.json(
        {
          error: res.error,
          ...(res.code ? { code: res.code } : {}),
          ...(res.matchedCategory ? { matchedCategory: res.matchedCategory } : {}),
        },
        res.status,
      );
    }
    return c.json(res, 201);
  });

  app.get('/api/sellers/:sellerId/reviews', (c) => {
    const rawChannel = c.req.query('channel');
    if (rawChannel !== undefined && rawChannel !== '' && rawChannel !== 'personal' && rawChannel !== 'merchant') {
      return c.json({ error: 'القناة المطلوبة غير صالحة.' }, 400);
    }
    const channel = rawChannel === 'merchant' ? 'merchant' : 'personal';
    const res = getPublicSellerReviews(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      c.req.param('sellerId'),
      channel,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.get('/api/reviews/buyer/:buyerId/private', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const res = getPrivateBuyerFeedback(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      c.req.param('buyerId'),
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/reviews/:reviewId/reply', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = replySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'نص الرد غير صالح.' }, 400);
    }

    const res = postSellerReviewReply(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      c.req.param('reviewId'),
      parsed.data.bodyAr,
    );
    if (!res.ok) {
      return c.json(
        {
          error: res.error,
          ...(res.code ? { code: res.code } : {}),
          ...(res.matchedCategory ? { matchedCategory: res.matchedCategory } : {}),
        },
        res.status,
      );
    }
    return c.json(res, 201);
  });

  app.post('/api/reviews/:reviewId/challenge', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = challengeSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات الاعتراض غير صالحة.' }, 400);
    }

    const res = createReviewChallenge(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      c.req.param('reviewId'),
      parsed.data,
    );
    if (!res.ok) {
      return c.json(
        {
          error: res.error,
          ...(res.code ? { code: res.code } : {}),
          ...(res.matchedCategory ? { matchedCategory: res.matchedCategory } : {}),
        },
        res.status,
      );
    }
    return c.json(res, 201);
  });

  app.get('/api/admin/reviews/challenges', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    return c.json(listAdminReviewChallenges({ db: deps.db, sqlite: deps.sqlite, now: deps.now }));
  });

  app.post('/api/admin/reviews/challenges/:challengeId/resolve', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = resolveChallengeSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات قرار المراجعة غير صالحة.' }, 400);
    }

    const res = resolveAdminReviewChallenge(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      staffOrRes.id,
      c.req.param('challengeId'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });
}
