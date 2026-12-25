import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase, type DatabaseBundle } from '../../src/server/db/connection';

import { cashCollectionEvents, disputeHolds, orders, users } from '../../src/server/db/schema';
import { createApp, type AppDependencies } from '../../src/server/http/app';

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

describe('DV-04 / DV-04B Integration: Complaint Intake, 48h Disputes, Appeals, Holds & Private Reliability', () => {
  const handles: Array<{ bundle: DatabaseBundle; tmpDir: string }> = [];

  function setupApp() {
    let clockMs = new Date('2026-12-01T10:00:00.000Z').getTime();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-dv04-disputes-'));
    const bundle = openDatabase(path.join(tmpDir, 'test.db'));

    const now = () => new Date(clockMs);
    const deps: AppDependencies = {
      db: bundle.db,
      sqlite: bundle.sqlite,
      otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
      imageStorage: new LocalDiskImageStorage(path.join(tmpDir, 'uploads')),
      now,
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
      deps,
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

  async function createCompletedCollectedOrder(params: {
    app: ReturnType<typeof createApp>;
    adminCookie: string;
    sellerCookie: string;
    buyerCookie: string;
    priceAgorot?: number;
    titleAr?: string;
    beforeHandover?: (orderId: string) => Promise<void>;
  }) {
    const priceAgorot = params.priceAgorot ?? 10000;
    const form = new FormData();
    form.append('file', new File([new Uint8Array(await sampleJpeg())], 'g.jpg', { type: 'image/jpeg' }));
    const upRes = await params.app.request('/api/uploads/garment-photo', {
      method: 'POST',
      headers: { Cookie: params.sellerCookie },
      body: form,
    });
    const { photoId } = (await upRes.json()) as { photoId: string };

    const createRes = await params.app.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: params.sellerCookie },
      body: JSON.stringify({
        sellerChannel: 'personal',
        listingType: 'sale',
        serviceMode: 'self',
        category: 'jackets',
        titleAr: params.titleAr ?? 'معطف صوف شتوي',
        descriptionAr: 'معطف بحالة ممتازة ومقاس دقيق.',
        colorAr: 'بني',
        sizeLabel: 'L',
        sizeType: 'letter',
        condition: 'like_new',
        noKnownDefects: true,
        defects: [],
        measurements: { chestWidthCm: 54, lengthCm: 72 },
        priceAgorot,
        fulfillmentOptions: ['shop_pickup'],
        area: 'جنين',
        photoIds: [photoId],
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      listing: { id: string; variants: Array<{ id: string }> };
    };

    const approveRes = await params.app.request(
      `/api/admin/moderation/listings/${created.listing.id}/decision`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: params.adminCookie },
        body: JSON.stringify({ decision: 'approve' }),
      },
    );
    expect(approveRes.status).toBe(200);

    const startRes = await params.app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: params.buyerCookie },
      body: JSON.stringify({
        fulfillmentMethod: 'shop_pickup',
        items: [{ listingId: created.listing.id, variantId: created.listing.variants[0]!.id, quantity: 1 }],
      }),
    });
    expect(startRes.status).toBe(201);
    const { checkoutSessionId } = (await startRes.json()) as { checkoutSessionId: string };

    const submitRes = await params.app.request(`/api/checkout/${checkoutSessionId}/submit`, {
      method: 'POST',
      headers: { Cookie: params.buyerCookie },
    });
    expect(submitRes.status).toBe(201);
    const submitted = (await submitRes.json()) as { orders: Array<{ id: string }> };
    const orderId = submitted.orders[0]!.id;

    const confirmRes = await params.app.request(`/api/seller/orders/${orderId}/confirm`, {
      method: 'POST',
      headers: { Cookie: params.sellerCookie },
    });
    expect(confirmRes.status).toBe(200);

    const arriveRes = await params.app.request(`/api/admin/orders/${orderId}/arrive-hub`, {
      method: 'POST',
      headers: { Cookie: params.adminCookie },
    });
    expect(arriveRes.status).toBe(200);

    await params.beforeHandover?.(orderId);
    const handoverRes = await params.app.request(`/api/admin/orders/${orderId}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: params.adminCookie },
      body: JSON.stringify({
        custodian: 'shop',
        actualCollectedAgorot: priceAgorot,
        deliveryFeeAgorot: 0,
      }),
    });
    expect(handoverRes.status).toBe(200);

    return { orderId, listingId: created.listing.id };
  }

  it('freezes settlement on private complaint intake, keeps hold on refund decision separate from cash, and enforces 48h window + privacy', async () => {

    const { app, bundle, advanceHours } = setupApp();

    const admin = await verifyUser(app, '+970599000010', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111110', 'أم سليم');
    const buyer = await verifyUser(app, '+970599222210', 'ليلى');
    const outsider = await verifyUser(app, '+970599333310', 'طارق');

    const { orderId } = await createCompletedCollectedOrder({
      app,
      adminCookie: admin.cookie,
      sellerCookie: seller.cookie,
      buyerCookie: buyer.cookie,
      priceAgorot: 10000,
    });

    // The buyer may complain until the 24h return window ends.
    advanceHours(20);

    // Accessible order selection returns order for buyer & staff, NOT for outsider
    const buyerOrdersRes = await app.request('/api/disputes/orders', {
      headers: { Cookie: buyer.cookie },
    });
    expect(buyerOrdersRes.status).toBe(200);
    const buyerOrdersBody = (await buyerOrdersRes.json()) as {
      items: Array<{ id: string; canOpenDispute: boolean; actorRole: string }>;
    };
    expect(buyerOrdersBody.items).toHaveLength(1);
    expect(buyerOrdersBody.items[0]!.id).toBe(orderId);
    expect(buyerOrdersBody.items[0]!.canOpenDispute).toBe(true);
    expect(buyerOrdersBody.items[0]!.actorRole).toBe('buyer');

    const outsiderOrdersRes = await app.request('/api/disputes/orders', {
      headers: { Cookie: outsider.cookie },
    });
    expect(((await outsiderOrdersRes.json()) as { items: unknown[] }).items).toHaveLength(0);

    const openComplaint = () => app.request('/api/disputes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        orderId,
        reason: 'undisclosed_defect',
        requestedRemedy: 'full_refund',
        detailsAr: 'يوجد تمزق واضح في البطانة الداخلية لم يُذكر في الإعلان.',
        evidence: [
          { kind: 'text_note', labelAr: 'وصف العيب', value: 'تمزق بطول ٥ سم قرب الكم الأيمن' },
        ],
      }),
    });
    // A failed complaint must not leave money frozen without a case.
    bundle.sqlite.exec(`CREATE TRIGGER reject_case BEFORE INSERT ON dispute_cases
      BEGIN SELECT RAISE(ABORT, 'failed case write'); END;`);
    app.onError((error, c) => {
      if (!error.message.includes('failed case write')) throw error;
      return c.json({ error: error.message }, 500);
    });
    expect((await openComplaint()).status).toBe(500);
    expect(bundle.db.select().from(disputeHolds).all()).toHaveLength(0);
    bundle.sqlite.exec('DROP TRIGGER reject_case');
    const openRes = await openComplaint();
    expect(openRes.status).toBe(201);
    const opened = (await openRes.json()) as {
      dispute: { id: string; status: string; holdActive: boolean };
      holdPlaced: boolean;
    };
    expect(opened.holdPlaced).toBe(true);
    expect(opened).not.toHaveProperty('heldAmountAgorot');
    expect(opened).not.toHaveProperty('invalidatedBatches');
    expect(bundle.db.select().from(disputeHolds).where(eq(disputeHolds.orderId, orderId)).get())
      .toMatchObject({ amountAgorot: 9500 });
    expect(opened.dispute.status).toBe('open_awaiting_response');
    expect(opened.dispute.holdActive).toBe(true);

    // Past the return window the order would be paid out. Weekly settlement cannot disburse it while disputed (MVP check #7)
    advanceHours(10);
    const postCashAction = (action: string) => app.request(`/api/admin/orders/${orderId}/${action}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ reason: 'تعديل التسوية', principalAgorot: 500 }),
    });
    expect((await postCashAction('dispute-hold/release')).status).toBe(409);
    expect((await postCashAction('partial-refund')).status).toBe(409);

    const runStlRes = await app.request('/api/admin/settlements/run-weekly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ sellerId: seller.userId }),
    });
    expect(runStlRes.status).toBe(409);

    // Privacy: outsider cannot view the dispute
    const outsiderDetail = await app.request(`/api/disputes/${opened.dispute.id}`, {
      headers: { Cookie: outsider.cookie },
    });
    expect(outsiderDetail.status).toBe(403);

    const caseUrl = `/api/disputes/${opened.dispute.id}`;
    const note = await app.request(caseUrl + '/responses', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ kind: 'admin_note', bodyAr: 'ملاحظة خاصة للإدارة' }),
    });
    expect(note.status).toBe(201);
    for (const account of [buyer, seller, admin]) {
      const headers = { Cookie: account.cookie };
      const count = account === admin ? 1 : 0;
      const response = await app.request(caseUrl, { headers });
      const detail = await response.json() as { responses: unknown[] };
      expect(detail.responses).toHaveLength(count);
      if (account === buyer) expect(detail).toMatchObject({ activeHold: null });
      const list = await app.request(account === admin ? '/api/admin/disputes' : '/api/disputes', { headers });
      expect(await list.json()).toMatchObject({ items: [{ responseCount: count }] });
    }

    for (const kind of ['agreement_accepted', 'appeal']) {
      const forged = await app.request(caseUrl + '/responses', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
        body: JSON.stringify({ kind, bodyAr: 'تأكيد التسوية' }),
      });
      expect(forged.status).toBe(400);
    }

    // 48h response window: admin cannot adjudicate before counterparty responds or 48h elapses
    const earlyDecideRes = await app.request(`/api/admin/disputes/${opened.dispute.id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        decidedRemedy: 'full_refund',
        decisionSummaryAr: 'قرار مبكر قبل انتهاء مهلة الرد.',
      }),
    });
    expect(earlyDecideRes.status).toBe(409);

    // Seller responds within 48h
    const respRes = await app.request(`/api/disputes/${opened.dispute.id}/responses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        kind: 'response',
        bodyAr: 'لم أنتبه للتمزق الداخلي عند التصوير وأوافق على مراجعة الإدارة.',
      }),
    });
    expect(respRes.status).toBe(201);
    const respBody = (await respRes.json()) as { status: string };
    expect(respBody.status).toBe('responded_under_review');

    const missingAmount = await app.request(`/api/admin/disputes/${opened.dispute.id}/decide`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ decidedRemedy: 'partial_refund', decisionSummaryAr: 'قرار استرداد جزئي' }),
    });
    expect(missingAmount.status).toBe(400);

    // Admin adjudicates with full_refund remedy:
    // Decision is recorded SEPARATELY from cash refund processing AND hold stays active!
    const decideRes = await app.request(`/api/admin/disputes/${opened.dispute.id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        decidedRemedy: 'full_refund',
        decidedRefundAgorot: 10000,
        decisionSummaryAr: 'ثبت وجود عيب غير معلن في البطانة؛ يستحق المشتري استرداداً كاملاً وتبقى التسوية معلّقة لحين صرف الاسترداد.',
        buyerReliabilityEvent: {
          eventType: 'justified_refusal',
          faultSource: 'seller_defect',
          notesAr: 'عيب غير معلن في القطعة، سجل المشتري يبقى سليماً.',
        },
      }),
    });
    expect(decideRes.status).toBe(200);
    const decided = (await decideRes.json()) as {
      dispute: { status: string; refundProcessingStatus: string; holdActive: boolean };
      holdKeptForRefund: boolean;
      holdReleased: boolean;
    };
    expect(decided.dispute.status).toBe('decided');
    expect(decided.dispute.refundProcessingStatus).toBe('pending_cash_refund');
    expect(decided.holdKeptForRefund).toBe(true);
    expect(decided.holdReleased).toBe(false);
    expect(decided.dispute.holdActive).toBe(true);

    // Cash processing MUST NOT have happened automatically
    const cashRefundEvents = bundle.db
      .select()
      .from(cashCollectionEvents)
      .where(eq(cashCollectionEvents.orderId, orderId))
      .all()
      .filter((e) => e.eventType === 'buyer_refund');
    expect(cashRefundEvents).toHaveLength(0);

    // Hold row in DB is still active
    const activeHolds = bundle.db
      .select()
      .from(disputeHolds)
      .where(eq(disputeHolds.orderId, orderId))
      .all()
      .filter((h) => h.status === 'active');
    expect(activeHolds).toHaveLength(1);

    expect((await postCashAction('partial-refund')).status).toBe(409);
    const cash = await app.request(`/api/admin/orders/${orderId}/full-refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ reason: 'تنفيذ قرار الاسترداد', actualRefundedAgorot: 10000 }),
    });
    expect(cash.status).toBe(200);
    const detail = await app.request(`/api/disputes/${opened.dispute.id}`, { headers: { Cookie: buyer.cookie } });
    expect(await detail.json()).toMatchObject({ dispute: { refundProcessingStatus: 'completed', holdActive: false } });

    const afterCash = await app.request(caseUrl + '/appeal', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({ reasonAr: 'أطلب مراجعة القرار بعد صرف المبلغ' }),
    });
    expect(afterCash.status).toBe(409);

    // Buyer reliability remained intact (MVP check #8) and is private to staff
    const buyerRelBlocked = await app.request(`/api/admin/buyers/${buyer.userId}/reliability`, {
      headers: { Cookie: seller.cookie },
    });
    expect(buyerRelBlocked.status).toBe(403);

    const buyerRelRes = await app.request(`/api/admin/buyers/${buyer.userId}/reliability`, {
      headers: { Cookie: admin.cookie },
    });
    expect(buyerRelRes.status).toBe(200);
    const relBody = (await buyerRelRes.json()) as {
      isPrivate: boolean;
      summary: { tier: string; unjustifiedCount90d: number; justifiedCount90d: number };
    };
    expect(relBody.isPrivate).toBe(true);
    expect(relBody.summary.tier).toBe('normal');
    expect(relBody.summary.unjustifiedCount90d).toBe(0);
    expect(relBody.summary.justifiedCount90d).toBe(1);
  });

  it.each(['upheld', 'overturned'])('handles a single %s appeal after dismissal and tracks buyer reliability', async outcome => {

    const { app, bundle, advanceHours } = setupApp();
    const admin = await verifyUser(app, '+970599000020', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111120', 'بائع ج');
    const buyer = await verifyUser(app, '+970599222220', 'مشتري ج');

    const { orderId } = await createCompletedCollectedOrder({
      app,
      adminCookie: admin.cookie,
      sellerCookie: seller.cookie,
      buyerCookie: buyer.cookie,
      priceAgorot: 8000,
    });

    const openRes = await app.request('/api/disputes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        orderId,
        reason: 'fit_or_change_of_mind',
        requestedRemedy: 'full_refund',
        detailsAr: 'غيرت رأيي بعد الاستلام رغم مطابقة القطعة للوصف.',
      }),
    });
    expect(openRes.status).toBe(201);
    const { dispute } = (await openRes.json()) as { dispute: { id: string } };

    // Advance 49 hours so 48h response window expires without seller needing to respond
    advanceHours(49);

    // Admin dismisses complaint -> calls releaseOrderDisputeHold(deps, orderId)
    const dismissRes = await app.request(`/api/admin/disputes/${dispute.id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        decidedRemedy: 'dismissed',
        decisionSummaryAr: 'القطعة مطابقة تماماً للوصف والبيع فردي بدون موافقة البائع على الإرجاع الاختياري.',
      }),
    });
    expect(dismissRes.status).toBe(200);
    expect(bundle.db.select().from(orders).where(eq(orders.id, orderId)).get()?.isDisputed).toBe(false);

    // Buyer submits the ONE allowed appeal -> re-freezes the order during appeal review
    const appealRes = await app.request(`/api/disputes/${dispute.id}/appeal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        reasonAr: 'أطلب مراجعة إضافية للقياسات المسجلة عند الاستلام.',
      }),
    });
    expect(appealRes.status).toBe(200);
    const appealed = (await appealRes.json()) as {
      dispute: { status: string; appealCount: number; holdActive: boolean };
    };
    expect(appealed.dispute.status).toBe('appealed');
    expect(appealed.dispute.appealCount).toBe(1);
    expect(appealed.dispute.holdActive).toBe(true);

    // Admin upholds dismissal on appeal -> closes final_closed & releases hold again
    const resolveAppealRes = await app.request(`/api/admin/disputes/${dispute.id}/appeal-decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        outcome,
        decidedRemedy: outcome === 'upheld' ? 'dismissed' : 'full_refund',
        appealDecisionAr: 'تمت إعادة فحص القياسات وتطابقها مع الإعلان؛ القرار النهائي رفض الشكوى.',
      }),
    });
    expect(resolveAppealRes.status).toBe(200);
    const finalClosed = (await resolveAppealRes.json()) as {
      dispute: { status: string; canAppeal: boolean };
    };
    expect(finalClosed.dispute.status).toBe('final_closed');
    expect(finalClosed.dispute.canAppeal).toBe(false);
    if (outcome === 'overturned') {
      expect(finalClosed.dispute).toMatchObject({ decidedRefundAgorot: 8000, holdActive: true });
      return;
    }
    expect(bundle.db.select().from(orders).where(eq(orders.id, orderId)).get()?.isDisputed).toBe(false);

    // Second appeal MUST be rejected (409)
    const secondAppealRes = await app.request(`/api/disputes/${dispute.id}/appeal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        reasonAr: 'محاولة استئناف ثانية يجب رفضها.',
      }),
    });
    expect(secondAppealRes.status).toBe(409);

    const recordIncident = (buyerId: string, faultSource: string) =>
      app.request('/api/admin/reliability/events', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
        body: JSON.stringify({
          buyerId, orderId, eventType: 'unjustified_refusal', faultSource, notesAr: 'تدقيق سبب الرفض',
        }),
      });
    expect((await recordIncident(buyer.userId, 'seller_defect')).status).toBe(400);
    expect((await recordIncident(seller.userId, 'buyer')).status).toBe(400);

    // Record 2 unjustified refusals -> escalates to delivery_prepayment
    const r1 = await app.request('/api/admin/reliability/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        buyerId: buyer.userId,
        orderId,
        eventType: 'unjustified_refusal',
        faultSource: 'buyer',
        notesAr: 'رفض استلام دون مبرر رغم مطابقة القطعة.',
      }),
    });
    expect(r1.status).toBe(201);

    const r2 = await app.request('/api/admin/reliability/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        buyerId: buyer.userId,
        eventType: 'no_show',
        faultSource: 'buyer',
        notesAr: 'عدم حضور متكرر للاستلام بدون إشعار.',
      }),
    });
    expect(r2.status).toBe(201);
    const r2Body = (await r2.json()) as {
      reliability: { summary: { tier: string; requiresDeliveryPrepayment: boolean } };
    };
    expect(r2Body.reliability.summary.tier).toBe('delivery_prepayment');
    expect(r2Body.reliability.summary.requiresDeliveryPrepayment).toBe(true);
  });

  it('supports documented mutual agreement keeping hold active for partial refund remedy', async () => {
    const { app, bundle } = setupApp();
    const admin = await verifyUser(app, '+970599000030', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111130', 'بائع د');
    const buyer = await verifyUser(app, '+970599222230', 'مشتري د');

    const { orderId } = await createCompletedCollectedOrder({
      app,
      adminCookie: admin.cookie,
      sellerCookie: seller.cookie,
      buyerCookie: buyer.cookie,
      priceAgorot: 12000,
    });

    const openRes = await app.request('/api/disputes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        orderId,
        reason: 'measurement_mismatch',
        requestedRemedy: 'partial_refund',
        detailsAr: 'طول الكم أقصر بـ ٣ سم من القياس المذكور.',
        disputedAmountAgorot: 3000,
      }),
    });
    expect(openRes.status).toBe(201);
    const { dispute } = (await openRes.json()) as { dispute: { id: string } };

    // Seller proposes partial refund of ₪30
    const propRes = await app.request(`/api/disputes/${dispute.id}/responses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        kind: 'agreement_proposal',
        bodyAr: 'أقترح استرداداً جزئياً بقيمة ٣٠ شيكل مع احتفاظ المشتري بالقطعة.',
        proposedRemedy: 'partial_refund',
        proposedAmountAgorot: 3000,
      }),
    });
    expect(propRes.status).toBe(201);

    // Buyer accepts mutual agreement
    const acceptRes = await app.request(`/api/disputes/${dispute.id}/agreement/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ confirmationNoteAr: 'موافق على الاسترداد الجزئي.' }),
    });
    expect(acceptRes.status).toBe(200);
    const accepted = (await acceptRes.json()) as {
      status: string;
      refundProcessingStatus: string;
      holdKeptForRefund: boolean;
      decidedRefundAgorot: number;
    };
    expect(accepted.status).toBe('mutual_agreement');
    expect(accepted.refundProcessingStatus).toBe('pending_cash_refund');
    expect(accepted.holdKeptForRefund).toBe(true);
    expect(accepted.decidedRefundAgorot).toBe(3000);
    const staffHeaders = { 'Content-Type': 'application/json', Cookie: admin.cookie };
    const replaceAgreement = await app.request(`/api/admin/disputes/${dispute.id}/decide`, {
      method: 'POST', headers: staffHeaders,
      body: JSON.stringify({ decidedRemedy: 'dismissed', decisionSummaryAr: 'محاولة تجاوز الاتفاق' }),
    });
    expect(replaceAgreement.status).toBe(409);
    const partial = await app.request(`/api/admin/orders/${orderId}/partial-refund`, {
      method: 'POST', headers: staffHeaders,
      body: JSON.stringify({ principalAgorot: 3000, actualRefundedAgorot: 3000, reason: 'تنفيذ الاتفاق' }),
    });
    expect(partial.status).toBe(200);
    const view = await app.request(`/api/disputes/${dispute.id}`, { headers: staffHeaders });
    expect(await view.json()).toMatchObject({
      dispute: { refundProcessingStatus: 'completed', holdActive: false },
      order: { paymentStatus: 'partially_refunded' },
    });
  });

  it('holds newly collected cash when a complaint predates handover', async () => {
    const { app, bundle } = setupApp();
    const admin = await verifyUser(app, '+970599000040', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111140', 'بائع');
    const buyer = await verifyUser(app, '+970599222240', 'مشتري');
    const { orderId } = await createCompletedCollectedOrder({
      app, adminCookie: admin.cookie, sellerCookie: seller.cookie, buyerCookie: buyer.cookie,
      beforeHandover: async id => {
        const response = await app.request('/api/disputes', {
          method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
          body: JSON.stringify({
            orderId: id, reason: 'non_delivery', requestedRemedy: 'full_refund',
            detailsAr: 'لم تصل القطعة في الموعد المتفق عليه',
          }),
        });
        expect(response.status).toBe(201);
      },
    });
    expect(bundle.db.select().from(disputeHolds).where(eq(disputeHolds.orderId, orderId)).get())
      .toMatchObject({ status: 'active', amountAgorot: 9500 });
  });

  it('rejects superseded agreement proposals even within the same timestamp', async () => {
    const { app, bundle } = setupApp();
    const admin = await verifyUser(app, '+970599000050', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111150', 'بائع ه');
    const buyer = await verifyUser(app, '+970599222250', 'مشتري ه');

    const { orderId } = await createCompletedCollectedOrder({
      app,
      adminCookie: admin.cookie,
      sellerCookie: seller.cookie,
      buyerCookie: buyer.cookie,
      priceAgorot: 12000,
    });

    const openRes = await app.request('/api/disputes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        orderId,
        reason: 'measurement_mismatch',
        requestedRemedy: 'partial_refund',
        detailsAr: 'المقاس يختلف عن الوصف.',
        disputedAmountAgorot: 4000,
      }),
    });
    const { dispute } = (await openRes.json()) as { dispute: { id: string } };

    const p1 = (await (await app.request(`/api/disputes/${dispute.id}/responses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        kind: 'agreement_proposal',
        bodyAr: 'المقترح الأول.',
        proposedRemedy: 'partial_refund',
        proposedAmountAgorot: 3000,
      }),
    })).json()) as { responseId: string };

    const p2 = (await (await app.request(`/api/disputes/${dispute.id}/responses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        kind: 'agreement_proposal',
        bodyAr: 'المقترح الثاني الأحدث.',
        proposedRemedy: 'partial_refund',
        proposedAmountAgorot: 2000,
      }),
    })).json()) as { responseId: string };

    // Superseded proposal cannot be accepted by buyer.
    const staleAccept = await app.request(`/api/disputes/${dispute.id}/agreement/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ responseId: p1.responseId }),
    });
    expect(staleAccept.status).toBe(409);

    // Accepting newest proposal by buyer (its own author) fails with 409.
    const selfAccept = await app.request(`/api/disputes/${dispute.id}/agreement/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({}),
    });
    expect(selfAccept.status).toBe(409);

    // Counterparty (seller) accepting newest proposal succeeds.
    const okAccept = await app.request(`/api/disputes/${dispute.id}/agreement/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({ responseId: p2.responseId }),
    });
    expect(okAccept.status).toBe(200);
    expect(await okAccept.json()).toMatchObject({
      status: 'mutual_agreement',
      decidedRefundAgorot: 2000,
    });
  });

  it('rejects inconsistent appeal outcome/remedy and refreshes holdId on overturned refund appeal', async () => {
    const { app, bundle, advanceHours } = setupApp();
    const admin = await verifyUser(app, '+970599000060', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyUser(app, '+970599111160', 'بائع و');
    const buyer = await verifyUser(app, '+970599222260', 'مشتري و');

    const { orderId } = await createCompletedCollectedOrder({
      app,
      adminCookie: admin.cookie,
      sellerCookie: seller.cookie,
      buyerCookie: buyer.cookie,
      priceAgorot: 9000,
    });

    const openRes = await app.request('/api/disputes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({
        orderId,
        reason: 'undisclosed_defect',
        requestedRemedy: 'full_refund',
        detailsAr: 'يوجد عيب غير مذكور في الوصف.',
      }),
    });
    const { dispute } = (await openRes.json()) as { dispute: { id: string; holdId: string | null } };
    advanceHours(49);

    // Dismiss -> releases initial hold.
    const dismissRes = await app.request(`/api/admin/disputes/${dispute.id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        decidedRemedy: 'dismissed',
        decisionSummaryAr: 'رفض أولي للشكوى.',
      }),
    });
    expect(dismissRes.status).toBe(200);

    // Appeal -> re-freezes order; then simulate hold released before overturned refund decision.
    const appealRes = await app.request(`/api/disputes/${dispute.id}/appeal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ reasonAr: 'طلب إعادة النظر بالصور.' }),
    });
    expect(appealRes.status).toBe(200);

    // Inconsistent: upheld with changed remedy -> 400.
    const badUpheld = await app.request(`/api/admin/disputes/${dispute.id}/appeal-decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        outcome: 'upheld',
        decidedRemedy: 'full_refund',
        appealDecisionAr: 'تناقض غير مسموح.',
      }),
    });
    expect(badUpheld.status).toBe(400);

    // Inconsistent: overturned with unchanged remedy -> 400.
    const badOverturned = await app.request(`/api/admin/disputes/${dispute.id}/appeal-decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        outcome: 'overturned',
        decidedRemedy: 'dismissed',
        appealDecisionAr: 'تناقض غير مسموح.',
      }),
    });
    expect(badOverturned.status).toBe(400);

    // Force hold released so resolveDisputeAppeal places a brand new hold and must update dispute_cases.hold_id.
    const { releaseOrderDisputeHold } = await import('../../src/server/services/settlement-service');
    expect(releaseOrderDisputeHold({ db: bundle.db, sqlite: bundle.sqlite }, orderId, 'release for test').ok).toBe(true);

    const resolveRes = await app.request(`/api/admin/disputes/${dispute.id}/appeal-decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        outcome: 'overturned',
        decidedRemedy: 'full_refund',
        appealDecisionAr: 'تم قبول الاستئناف وإرجاع كامل المبلغ.',
      }),
    });
    expect(resolveRes.status).toBe(200);
    const resolved = (await resolveRes.json()) as { dispute: { holdId: string | null; holdActive: boolean } };
    const activeHold = bundle.sqlite
      .prepare("SELECT id FROM dispute_holds WHERE order_id = ? AND status = 'active'")
      .get(orderId) as { id: string } | undefined;
    expect(resolved.dispute.holdActive).toBe(true);
    expect(activeHold?.id).toBeTruthy();
    expect(activeHold!.id).not.toBe(dispute.holdId);
    expect(resolved.dispute.holdId).toBe(activeHold!.id);
  });
});
