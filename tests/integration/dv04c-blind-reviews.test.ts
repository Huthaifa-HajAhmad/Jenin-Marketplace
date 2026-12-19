import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase, type DatabaseBundle } from '../../src/server/db/connection';
import { listings, orderReviews, orders, users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';

function extractCookie(res: Response): string {
  const raw = res.headers.get('set-cookie');
  if (!raw) throw new Error('Missing cookie');
  return raw.split(';')[0]!;
}

async function sampleJpeg(): Promise<Buffer> {
  return sharp({
    create: { width: 80, height: 80, channels: 3, background: { r: 41, g: 91, b: 66 } },
  })
    .jpeg()
    .toBuffer();
}

describe('DV-04C Integration: 7-Day Blind Mutual Reviews, Replies & Moderation Challenges', () => {
  const handles: Array<{ bundle: DatabaseBundle; tmpDir: string }> = [];

  function setupApp() {
    let clockMs = new Date('2026-12-01T10:00:00.000Z').getTime();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-dv04c-'));
    const bundle = openDatabase(path.join(tmpDir, 'test.db'));

    const deps = {
      db: bundle.db,
      sqlite: bundle.sqlite,
      otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
      imageStorage: new LocalDiskImageStorage(path.join(tmpDir, 'uploads')),
      now: () => new Date(clockMs),
      config: {
        inspectionDecisionHours: 24,
        acceptedOfferCheckoutHours: 12,
        returnWindowHours: 24,
        defaultParcelDeliveryFeeAgorot: 2000,
      },
    };
    const app = createApp(deps);

    handles.push({ bundle, tmpDir });
    return {
      app,
      bundle,
      advanceHours: (h: number) => {
        clockMs += h * 60 * 60 * 1000;
      },
      advanceDays: (d: number) => {
        clockMs += d * 24 * 60 * 60 * 1000;
      },
    };
  }

  afterEach(() => {
    while (handles.length > 0) {
      const h = handles.pop()!;
      h.bundle.sqlite.close();
      fs.rmSync(h.tmpDir, { recursive: true, force: true });
    }
  });

  async function verifyUser(app: ReturnType<typeof createApp>, phone: string, aliasName: string) {
    const reqRes = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    const { devCode } = (await reqRes.json()) as { devCode: string };
    const verRes = await app.request('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, code: devCode, aliasName, area: 'جنين', isAdultConfirmed: true }),
    });
    const { user } = (await verRes.json()) as { user: { id: string } };
    return { cookie: extractCookie(verRes), userId: user.id };
  }

  async function createCompletedHandedOverOrder(
    app: ReturnType<typeof createApp>,
    adminCookie: string,
    sellerCookie: string,
    buyerCookie: string,
    titleAr: string,
  ): Promise<{ orderId: string; listingId: string }> {
    const form = new FormData();
    form.append('file', new File([new Uint8Array(await sampleJpeg())], 'g.jpg', { type: 'image/jpeg' }));
    const upRes = await app.request('/api/uploads/garment-photo', {
      method: 'POST',
      headers: { Cookie: sellerCookie },
      body: form,
    });
    const { photoId } = (await upRes.json()) as { photoId: string };

    const createRes = await app.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sellerCookie },
      body: JSON.stringify({
        photoIds: [photoId],
        sellerChannel: 'personal',
        listingType: 'sale',
        serviceMode: 'self',
        category: 'jackets',
        titleAr,
        descriptionAr: 'جاكيت نظيف جدا بحالة ممتازة ومقاس دقيق',
        colorAr: 'كحلي',
        sizeLabel: 'L',
        sizeType: 'letter',
        condition: 'worn_once',
        noKnownDefects: true,
        measurements: { chestWidthCm: 54, lengthCm: 68 },
        priceAgorot: 10000,
        fulfillmentOptions: ['shop_pickup'],
        area: 'جنين',
      }),
    });
    expect(createRes.status).toBe(201);
    const { listing } = (await createRes.json()) as {
      listing: { id: string; variants: Array<{ id: string }> };
    };

    const modRes = await app.request(`/api/admin/moderation/listings/${listing.id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ decision: 'approve' }),
    });
    expect(modRes.status).toBe(200);

    const startRes = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerCookie },
      body: JSON.stringify({
        fulfillmentMethod: 'shop_pickup',
        items: [{ listingId: listing.id, variantId: listing.variants[0]!.id, quantity: 1 }],
      }),
    });
    expect(startRes.status).toBe(201);
    const { checkoutSessionId } = (await startRes.json()) as { checkoutSessionId: string };

    const submitRes = await app.request(`/api/checkout/${checkoutSessionId}/submit`, {
      method: 'POST',
      headers: { Cookie: buyerCookie },
    });
    expect(submitRes.status).toBe(201);
    const { orders: createdOrders } = (await submitRes.json()) as {
      orders: Array<{ id: string }>;
    };
    const orderId = createdOrders[0]!.id;

    const confirmRes = await app.request(`/api/seller/orders/${orderId}/confirm`, {
      method: 'POST',
      headers: { Cookie: sellerCookie },
    });
    expect(confirmRes.status).toBe(200);

    const arriveRes = await app.request(`/api/admin/orders/${orderId}/arrive-hub`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });
    expect(arriveRes.status).toBe(200);

    const handoverRes = await app.request(`/api/admin/orders/${orderId}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        custodian: 'shop',
        actualCollectedAgorot: 10000,
        deliveryFeeAgorot: 0,
      }),
    });
    expect(handoverRes.status).toBe(200);

    return { orderId, listingId: listing.id };
  }

  it('enforces blind reveal until mutual submission, keeps buyer feedback private, and supports replies and challenges', async () => {
    const { app, bundle } = setupApp();
    const admin = await verifyUser(app, '+970599100001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();

    const seller = await verifyUser(app, '+970599100002', 'أم سلمى');
    const buyer = await verifyUser(app, '+970599100003', 'رندة');
    const outsider = await verifyUser(app, '+970599100004', 'زائر');

    const { orderId } = await createCompletedHandedOverOrder(
      app,
      admin.cookie,
      seller.cookie,
      buyer.cookie,
      'جاكيت صوف كحلي',
    );

    // Outsider cannot review
    const outsiderRes = await app.request(`/api/orders/${orderId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: outsider.cookie },
      body: JSON.stringify({
        overallRating: 5,
        accuracyRating: 5,
        conditionRating: 5,
        communicationRating: 5,
        preparationRating: 5,
      }),
    });
    expect(outsiderRes.status).toBe(403);

    // Contact sharing in review comment is blocked
    const contactRes = await app.request(`/api/orders/${orderId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        overallRating: 5,
        accuracyRating: 5,
        conditionRating: 5,
        communicationRating: 5,
        preparationRating: 5,
        commentAr: 'تواصل معي على واتساب 0599123456',
      }),
    });
    expect(contactRes.status).toBe(400);
    const contactBody = (await contactRes.json()) as { code?: string };
    expect(contactBody.code).toBe('CONTACT_SHARING_BLOCKED');

    // Buyer submits valid 5-dimension review (with measurements preserved!)
    const buyerRevRes = await app.request(`/api/orders/${orderId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        overallRating: 5,
        accuracyRating: 5,
        conditionRating: 4,
        communicationRating: 5,
        preparationRating: 5,
        commentAr: 'القطعة مطابقة تماماً، الطول ٦٨ سم والسعر ١٠٠ شيكل مناسب جداً.',
      }),
    });
    expect(buyerRevRes.status).toBe(201);
    const buyerRevJson = (await buyerRevRes.json()) as {
      review: { id: string };
      revealState: { isRevealed: boolean; revealReason: string };
    };
    expect(buyerRevJson.revealState.isRevealed).toBe(false);
    expect(buyerRevJson.revealState.revealReason).toBe('hidden');

    // Public seller reviews MUST stay hidden while blind
    const pubBefore = await app.request(`/api/sellers/${seller.userId}/reviews`);
    expect(pubBefore.status).toBe(200);
    const pubBeforeJson = (await pubBefore.json()) as {
      summary: { reviewCount: number };
      reviews: unknown[];
    };
    expect(pubBeforeJson.summary.reviewCount).toBe(0);
    expect(pubBeforeJson.reviews).toHaveLength(0);

    // Seller cannot reply before reveal
    const earlyReply = await app.request(`/api/reviews/${buyerRevJson.review.id}/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({ bodyAr: 'شكراً جزيلاً على التعامل الراقي.' }),
    });
    expect(earlyReply.status).toBe(409);

    // Seller submits private buyer review -> triggers immediate mutual reveal
    const sellerRevRes = await app.request(`/api/orders/${orderId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        overallRating: 5,
        buyerReliabilityTag: 'reliable_pickup',
        subjectiveNoteAr: 'مشتري ملتزم بالموعد ولطيف في التواصل.',
      }),
    });
    expect(sellerRevRes.status).toBe(201);
    const sellerRevJson = (await sellerRevRes.json()) as {
      revealState: { isRevealed: boolean; revealReason: string };
    };
    expect(sellerRevJson.revealState.isRevealed).toBe(true);
    expect(sellerRevJson.revealState.revealReason).toBe('both_submitted');

    // Public seller reviews now show ONLY buyer_to_seller review with 5-dimension summary
    const pubAfter = await app.request(`/api/sellers/${seller.userId}/reviews`);
    expect(pubAfter.status).toBe(200);
    const pubAfterJson = (await pubAfter.json()) as {
      seller: { displayName: string; phoneE164?: string };
      summary: {
        reviewCount: number;
        averageOverall: number;
        averageCondition: number;
      };
      reviews: Array<{ id: string; reviewerAlias: string; commentAr: string }>;
    };
    expect(pubAfterJson.seller.displayName).toBe('أم سلمى');
    expect(pubAfterJson.seller.phoneE164).toBeUndefined();
    expect(pubAfterJson.summary.reviewCount).toBe(1);
    expect(pubAfterJson.summary.averageOverall).toBe(5);
    expect(pubAfterJson.summary.averageCondition).toBe(4);
    expect(pubAfterJson.reviews).toHaveLength(1);
    expect(pubAfterJson.reviews[0]!.reviewerAlias).toBe('رندة');

    // Private buyer feedback is forbidden to non-staff (buyer, seller, outsider)
    const privBuyerBySeller = await app.request(`/api/reviews/buyer/${buyer.userId}/private`, {
      headers: { Cookie: seller.cookie },
    });
    expect(privBuyerBySeller.status).toBe(403);

    // Staff/admin CAN view private buyer feedback with documented reliability separated from subjective notes
    const privBuyerByAdmin = await app.request(`/api/reviews/buyer/${buyer.userId}/private`, {
      headers: { Cookie: admin.cookie },
    });
    expect(privBuyerByAdmin.status).toBe(200);
    const privJson = (await privBuyerByAdmin.json()) as {
      documentedReliability: { reliablePickupCount: number; penalizedIncidentCount: number };
      subjectiveFeedback: Array<{ subjectiveNoteAr: string }>;
    };
    expect(privJson.documentedReliability.reliablePickupCount).toBe(1);
    expect(privJson.documentedReliability.penalizedIncidentCount).toBe(0);
    expect(privJson.subjectiveFeedback[0]!.subjectiveNoteAr).toContain('مشتري ملتزم');

    // Seller posts public reply
    const replyRes = await app.request(`/api/reviews/${buyerRevJson.review.id}/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({ bodyAr: 'شكراً لكِ، تلبسيها بالهنا!' }),
    });
    expect(replyRes.status).toBe(201);

    // Duplicate reply rejected
    const dupReplyRes = await app.request(`/api/reviews/${buyerRevJson.review.id}/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({ bodyAr: 'رد إضافي' }),
    });
    expect(dupReplyRes.status).toBe(409);

    // Seller challenges the review
    const challengeRes = await app.request(`/api/reviews/${buyerRevJson.review.id}/challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        category: 'inaccurate_claim',
        reasonAr: 'تقييم حالة القطعة غير منصف لأنها جديدة بالكرت.',
      }),
    });
    expect(challengeRes.status).toBe(201);
    const { challenge } = (await challengeRes.json()) as { challenge: { id: string } };

    // Admin lists and resolves challenge with hide_review
    const listChRes = await app.request('/api/admin/reviews/challenges', {
      headers: { Cookie: admin.cookie },
    });
    expect(listChRes.status).toBe(200);
    const listChJson = (await listChRes.json()) as { items: Array<{ id: string; status: string }> };
    expect(listChJson.items).toHaveLength(1);
    expect(listChJson.items[0]!.status).toBe('open');

    const resolveRes = await app.request(`/api/admin/reviews/challenges/${challenge.id}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        decision: 'hide_review',
        resolutionNoteAr: 'تم التحقق من تقرير الفحص وإزالة التقييم غير المطابق.',
      }),
    });
    expect(resolveRes.status).toBe(200);

    // Public seller reviews now exclude the removed review
    const pubAfterHide = await app.request(`/api/sellers/${seller.userId}/reviews`);
    const pubAfterHideJson = (await pubAfterHide.json()) as {
      summary: { reviewCount: number };
      reviews: unknown[];
    };
    expect(pubAfterHideJson.summary.reviewCount).toBe(0);
    expect(pubAfterHideJson.reviews).toHaveLength(0);
  });

  it('reveals one-sided review after 7-day window closes, blocks late submissions, protects legitimate returns, and excludes donations', async () => {
    const { app, bundle, advanceDays } = setupApp();
    const admin = await verifyUser(app, '+970599200001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();

    const seller = await verifyUser(app, '+970599200002', 'محل النور');
    const buyer = await verifyUser(app, '+970599200003', 'سارة');

    const { orderId } = await createCompletedHandedOverOrder(
      app,
      admin.cookie,
      seller.cookie,
      buyer.cookie,
      'معطف شتوي بيج',
    );

    // Buyer submits on Day 0
    const rev1 = await app.request(`/api/orders/${orderId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        overallRating: 4,
        accuracyRating: 4,
        conditionRating: 4,
        communicationRating: 5,
        preparationRating: 4,
        commentAr: 'جيد جداً ومريح.',
      }),
    });
    expect(rev1.status).toBe(201);

    // Day 5: still hidden
    advanceDays(5);
    const pubDay5 = await app.request(`/api/sellers/${seller.userId}/reviews`);
    const pubDay5Json = (await pubDay5.json()) as { reviews: unknown[] };
    expect(pubDay5Json.reviews).toHaveLength(0);

    // Day 8: auto-revealed by window close, and late seller submission rejected
    advanceDays(3);
    const pubDay8 = await app.request(`/api/sellers/${seller.userId}/reviews`);
    const pubDay8Json = (await pubDay8.json()) as {
      summary: { reviewCount: number; averageOverall: number };
      reviews: Array<{ id: string }>;
    };
    expect(pubDay8Json.summary.reviewCount).toBe(1);
    expect(pubDay8Json.summary.averageOverall).toBe(4);

    const lateSeller = await app.request(`/api/orders/${orderId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        overallRating: 3,
        buyerReliabilityTag: 'late_pickup',
      }),
    });
    expect(lateSeller.status).toBe(409);

    // Legitimate return / refunded order never penalizes buyer reliability
    const { orderId: refundedOrderId } = await createCompletedHandedOverOrder(
      app,
      admin.cookie,
      seller.cookie,
      buyer.cookie,
      'بلوزة صيفية',
    );
    bundle.db
      .update(orders)
      .set({ paymentStatus: 'refunded', custodyStatus: 'refunded' })
      .where(eq(orders.id, refundedOrderId))
      .run();

    const sellerRefundedRev = await app.request(`/api/orders/${refundedOrderId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        overallRating: 2,
        buyerReliabilityTag: 'unjustified_refusal',
        subjectiveNoteAr: 'المشتري أعاد القطعة.',
      }),
    });
    expect(sellerRefundedRev.status).toBe(201);

    // Unrevealed private buyer feedback stays hidden while blind clock is still open
    const privBeforeReveal = await app.request(`/api/reviews/buyer/${buyer.userId}/private`, {
      headers: { Cookie: admin.cookie },
    });
    const privBeforeRevealJson = (await privBeforeReveal.json()) as {
      documentedReliability: { totalReviews: number; penalizedIncidentCount: number };
      subjectiveFeedback: unknown[];
    };
    expect(privBeforeRevealJson.documentedReliability.totalReviews).toBe(0);
    expect(privBeforeRevealJson.subjectiveFeedback).toHaveLength(0);

    // Advance past 7-day blind window so the refunded order review is revealed
    advanceDays(8);

    const privRes = await app.request(`/api/reviews/buyer/${buyer.userId}/private`, {
      headers: { Cookie: admin.cookie },
    });
    const privJson = (await privRes.json()) as {
      documentedReliability: {
        totalReviews: number;
        penalizedIncidentCount: number;
        unjustifiedRefusalCount: number;
        records: Array<{ countsAgainstReliability: boolean; buyerReliabilityTag: string | null }>;
      };
      subjectiveFeedback: Array<Record<string, unknown>>;
    };
    expect(privJson.documentedReliability.totalReviews).toBe(1);
    expect(privJson.documentedReliability.penalizedIncidentCount).toBe(0);
    expect(privJson.documentedReliability.unjustifiedRefusalCount).toBe(0);
    expect(privJson.documentedReliability.records[0]!.countsAgainstReliability).toBe(false);
    expect(privJson.subjectiveFeedback[0]).not.toHaveProperty('buyerReliabilityTag');
    expect(privJson.subjectiveFeedback[0]).not.toHaveProperty('countsAgainstReliability');

    // Donation orders are excluded from reviews
    const { orderId: donationOrderId, listingId: donationListingId } =
      await createCompletedHandedOverOrder(
        app,
        admin.cookie,
        seller.cookie,
        buyer.cookie,
        'قطعة تبرع شتوية',
      );
    bundle.db
      .update(listings)
      .set({ listingType: 'donation' })
      .where(eq(listings.id, donationListingId))
      .run();

    const donationRev = await app.request(`/api/orders/${donationOrderId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        overallRating: 5,
        accuracyRating: 5,
        conditionRating: 5,
        communicationRating: 5,
        preparationRating: 5,
      }),
    });
    expect(donationRev.status).toBe(400);

    const mineRes = await app.request('/api/reviews/mine', {
      headers: { Cookie: buyer.cookie },
    });
    expect(mineRes.status).toBe(200);
    const mineJson = (await mineRes.json()) as { orders: Array<{ orderId: string }> };
    expect(mineJson.orders.some((o) => o.orderId === donationOrderId)).toBe(false);
  });

  it('enforces public/participant privacy, challenge eligibility, blind/removed private feedback, and partial/later refund protection', async () => {
    const { app, bundle } = setupApp();
    const admin = await verifyUser(app, '+970599300001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();

    const seller = await verifyUser(app, '+970599300002', 'بائع الخصوصية');
    const buyer = await verifyUser(app, '+970599300003', 'مشتري فقط');
    const buyerOnly = await verifyUser(app, '+970599300004', 'اسم خاص للمشتري');

    // Public seller reviews MUST reject arbitrary buyer-only IDs (404, no alias/area leak)
    const buyerOnlyLookup = await app.request(`/api/sellers/${buyerOnly.userId}/reviews`);
    expect(buyerOnlyLookup.status).toBe(404);

    const { orderId } = await createCompletedHandedOverOrder(
      app,
      admin.cookie,
      seller.cookie,
      buyer.cookie,
      'قميص قطن أبيض',
    );

    // Buyer submits first (still blind)
    const buyerRevRes = await app.request(`/api/orders/${orderId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        overallRating: 4,
        accuracyRating: 4,
        conditionRating: 4,
        communicationRating: 4,
        preparationRating: 4,
        commentAr: 'قطعة جيدة جداً.',
      }),
    });
    expect(buyerRevRes.status).toBe(201);
    const { review: buyerRev } = (await buyerRevRes.json()) as { review: { id: string } };

    // Seller checks /api/reviews/mine while blind: no buyerId, no counterpartySubmitted leak
    const sellerMineBlind = await app.request('/api/reviews/mine', {
      headers: { Cookie: seller.cookie },
    });
    expect(sellerMineBlind.status).toBe(200);
    const sellerMineBlindJson = (await sellerMineBlind.json()) as {
      orders: Array<Record<string, unknown>>;
    };
    expect(sellerMineBlindJson.orders).toHaveLength(1);
    expect(sellerMineBlindJson.orders[0]).not.toHaveProperty('buyerId');
    expect(sellerMineBlindJson.orders[0]!.counterpartySubmitted).toBeUndefined();

    // Seller cannot challenge an unrevealed review
    const earlyChallenge = await app.request(`/api/reviews/${buyerRev.id}/challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        category: 'inaccurate_claim',
        reasonAr: 'اعتراض قبل الكشف المتبادل.',
      }),
    });
    expect(earlyChallenge.status).toBe(409);

    // Seller submits private review -> mutual reveal
    const sellerRevRes = await app.request(`/api/orders/${orderId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        overallRating: 2,
        buyerReliabilityTag: 'unjustified_refusal',
        subjectiveNoteAr: 'تأخر في الاستلام الأولي.',
      }),
    });
    expect(sellerRevRes.status).toBe(201);
    const sellerRevBody = (await sellerRevRes.json()) as {
      review: Record<string, unknown> & { id: string };
    };
    expect(sellerRevBody.review).not.toHaveProperty('revieweeId');

    // Buyer CANNOT challenge private seller_to_buyer review
    const buyerChallengePrivate = await app.request(
      `/api/reviews/${sellerRevBody.review.id}/challenge`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
        body: JSON.stringify({
          category: 'inaccurate_claim',
          reasonAr: 'محاولة اعتراض على تقييم داخلي.',
        }),
      },
    );
    expect(buyerChallengePrivate.status).toBe(400);

    // Seller challenges revealed public review
    const sellerChallengeRes = await app.request(`/api/reviews/${buyerRev.id}/challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        category: 'inaccurate_claim',
        reasonAr: 'التعليق لا يعكس حالة القطعة الفعلية.',
      }),
    });
    expect(sellerChallengeRes.status).toBe(201);
    const { challenge } = (await sellerChallengeRes.json()) as { challenge: { id: string } };

    // Public seller reviews MUST omit orderId and challenge info
    const pubWithChallenge = await app.request(`/api/sellers/${seller.userId}/reviews`);
    expect(pubWithChallenge.status).toBe(200);
    const pubWithChallengeJson = (await pubWithChallenge.json()) as {
      reviews: Array<Record<string, unknown>>;
    };
    expect(pubWithChallengeJson.reviews).toHaveLength(1);
    expect(pubWithChallengeJson.reviews[0]).not.toHaveProperty('orderId');
    expect(pubWithChallengeJson.reviews[0]).not.toHaveProperty('challenge');

    // Admin resolves challenge with redact_comment + private note
    const redactRes = await app.request(`/api/admin/reviews/challenges/${challenge.id}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        decision: 'redact_comment',
        resolutionNoteAr: 'ملاحظة داخلية سرية للمشرفين فقط.',
      }),
    });
    expect(redactRes.status).toBe(200);

    // Participant /api/reviews/mine MUST NOT expose moderationNoteAr or resolutionNoteAr
    const sellerMineRedacted = await app.request('/api/reviews/mine', {
      headers: { Cookie: seller.cookie },
    });
    const sellerMineRedactedJson = (await sellerMineRedacted.json()) as {
      orders: Array<{
        publicSellerReview: Record<string, unknown> & { challenge?: Record<string, unknown> };
      }>;
    };
    const pubRevInMine = sellerMineRedactedJson.orders[0]!.publicSellerReview;
    expect(pubRevInMine).not.toHaveProperty('moderationNoteAr');
    expect(pubRevInMine.challenge).not.toHaveProperty('resolutionNoteAr');

    // Removed review: hidden from participants in /api/reviews/mine and cannot be challenged
    const { orderId: removedOrderId } = await createCompletedHandedOverOrder(
      app,
      admin.cookie,
      seller.cookie,
      buyer.cookie,
      'معطف رمادي',
    );
    const remBuyerRevRes = await app.request(`/api/orders/${removedOrderId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        overallRating: 1,
        accuracyRating: 1,
        conditionRating: 1,
        communicationRating: 1,
        preparationRating: 1,
        commentAr: 'تقييم مسيء ستتم إزالته.',
      }),
    });
    const { review: remBuyerRev } = (await remBuyerRevRes.json()) as { review: { id: string } };
    const remSellerRevRes = await app.request(`/api/orders/${removedOrderId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        overallRating: 3,
        buyerReliabilityTag: 'late_pickup',
        subjectiveNoteAr: 'ملاحظة ستتم إزالتها.',
      }),
    });
    const { review: remSellerRev } = (await remSellerRevRes.json()) as { review: { id: string } };

    // Mark both reviews removed via moderation
    bundle.db
      .update(orderReviews)
      .set({ moderationStatus: 'removed', moderationNoteAr: 'إزالة إدارية داخلية' })
      .where(eq(orderReviews.id, remBuyerRev.id))
      .run();
    bundle.db
      .update(orderReviews)
      .set({ moderationStatus: 'removed', moderationNoteAr: 'إزالة إدارية داخلية' })
      .where(eq(orderReviews.id, remSellerRev.id))
      .run();

    // Seller cannot challenge a removed review
    const challengeRemoved = await app.request(`/api/reviews/${remBuyerRev.id}/challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        category: 'abusive_language',
        reasonAr: 'محاولة اعتراض على تقييم مُزال.',
      }),
    });
    expect(challengeRemoved.status).toBe(409);

    // Removed review hidden from both seller and buyer in /api/reviews/mine
    const sellerMineAfterRemove = await app.request('/api/reviews/mine', {
      headers: { Cookie: seller.cookie },
    });
    const sellerMineAfterRemoveJson = (await sellerMineAfterRemove.json()) as {
      orders: Array<{ orderId: string; publicSellerReview: unknown; canChallenge: boolean }>;
    };
    const remOrderSellerView = sellerMineAfterRemoveJson.orders.find(
      (o) => o.orderId === removedOrderId,
    )!;
    expect(remOrderSellerView.publicSellerReview).toBeNull();
    expect(remOrderSellerView.canChallenge).toBe(false);

    const buyerMineAfterRemove = await app.request('/api/reviews/mine', {
      headers: { Cookie: buyer.cookie },
    });
    const buyerMineAfterRemoveJson = (await buyerMineAfterRemove.json()) as {
      orders: Array<{ orderId: string; publicSellerReview: unknown; myReview: unknown }>;
    };
    const remOrderBuyerView = buyerMineAfterRemoveJson.orders.find(
      (o) => o.orderId === removedOrderId,
    )!;
    expect(remOrderBuyerView.publicSellerReview).toBeNull();
    expect(remOrderBuyerView.myReview).toBeNull();

    // Later refund on the FIRST order (after seller already submitted unjustified_refusal) MUST NOT penalize buyer!
    // Also test a partially refunded order.
    bundle.db
      .update(orders)
      .set({ paymentStatus: 'partially_refunded', refundedAt: '2026-12-02T12:00:00.000Z' })
      .where(eq(orders.id, orderId))
      .run();

    const privBuyerRes = await app.request(`/api/reviews/buyer/${buyer.userId}/private`, {
      headers: { Cookie: admin.cookie },
    });
    expect(privBuyerRes.status).toBe(200);
    const privBuyerJson = (await privBuyerRes.json()) as {
      documentedReliability: {
        totalReviews: number;
        penalizedIncidentCount: number;
        unjustifiedRefusalCount: number;
        latePickupCount: number;
        records: Array<Record<string, unknown>>;
      };
      subjectiveFeedback: Array<Record<string, unknown>>;
    };
    // Removed review (remSellerRev) excluded -> only 1 review (orderId)
    expect(privBuyerJson.documentedReliability.totalReviews).toBe(1);
    expect(privBuyerJson.documentedReliability.penalizedIncidentCount).toBe(0);
    expect(privBuyerJson.documentedReliability.unjustifiedRefusalCount).toBe(0);
    expect(privBuyerJson.documentedReliability.latePickupCount).toBe(0);
    expect(privBuyerJson.documentedReliability.records).toHaveLength(1);
    expect(privBuyerJson.documentedReliability.records[0]!.countsAgainstReliability).toBe(false);
    expect(privBuyerJson.documentedReliability.records[0]).not.toHaveProperty('overallRating');
    expect(privBuyerJson.documentedReliability.records[0]).not.toHaveProperty('subjectiveNoteAr');
    expect(privBuyerJson.subjectiveFeedback).toHaveLength(1);
    expect(privBuyerJson.subjectiveFeedback[0]).not.toHaveProperty('buyerReliabilityTag');
    expect(privBuyerJson.subjectiveFeedback[0]).not.toHaveProperty('countsAgainstReliability');
  });
});
