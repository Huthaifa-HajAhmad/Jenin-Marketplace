import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase, type DatabaseBundle } from '../../src/server/db/connection';
import { users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';

function extractCookie(res: Response): string {
  const raw = res.headers.get('set-cookie');
  if (!raw) throw new Error('Missing cookie');
  return raw.split(';')[0]!;
}

async function sampleJpeg(): Promise<Buffer> {
  return sharp({
    create: { width: 80, height: 80, channels: 3, background: { r: 28, g: 112, b: 84 } },
  })
    .jpeg()
    .toBuffer();
}

describe('DV-05A Integration: Private Donations Domain, Discovery, Reservation & Handover', () => {
  const handles: Array<{ bundle: DatabaseBundle; tmpDir: string }> = [];

  function setupApp() {
    let clockMs = new Date('2026-12-01T10:00:00.000Z').getTime();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-dv05a-'));
    const bundle = openDatabase(path.join(tmpDir, 'test.db'));

    const deps = {
      db: bundle.db,
      sqlite: bundle.sqlite,
      otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
      imageStorage: new LocalDiskImageStorage(path.join(tmpDir, 'uploads')),
      now: () => new Date(clockMs),
      config: {
        defaultParcelDeliveryFeeAgorot: 2000,
      },
    };
    const app = createApp(deps);

    handles.push({ bundle, tmpDir });
    return {
      app,
      bundle,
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

  async function verifyUser(
    app: ReturnType<typeof createApp>,
    phone: string,
    aliasName: string,
    area = 'جنين',
  ) {
    const reqRes = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    const { devCode } = (await reqRes.json()) as { devCode: string };
    const verRes = await app.request('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, code: devCode, aliasName, area, isAdultConfirmed: true }),
    });
    const { user } = (await verRes.json()) as { user: { id: string } };
    return { cookie: extractCookie(verRes), userId: user.id };
  }

  async function publishApprovedListing(
    app: ReturnType<typeof createApp>,
    adminCookie: string,
    sellerCookie: string,
    opts: {
      listingType: 'donation' | 'sale';
      titleAr: string;
      fulfillmentOptions?: Array<'shop_pickup' | 'courier_delivery'>;
    },
  ): Promise<string> {
    const form = new FormData();
    form.append('file', new File([new Uint8Array(await sampleJpeg())], 'g.jpg', { type: 'image/jpeg' }));
    const upRes = await app.request('/api/uploads/garment-photo', {
      method: 'POST',
      headers: { Cookie: sellerCookie },
      body: form,
    });
    expect(upRes.status).toBe(201);
    const { photoId } = (await upRes.json()) as { photoId: string };

    const createRes = await app.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sellerCookie },
      body: JSON.stringify({
        photoIds: [photoId],
        sellerChannel: 'personal',
        listingType: opts.listingType,
        serviceMode: 'self',
        category: 'jackets',
        titleAr: opts.titleAr,
        descriptionAr: 'جاكيت شتوي نظيف ومرتب جدا بحالة ممتازة',
        colorAr: 'كحلي',
        sizeLabel: 'L',
        sizeType: 'letter',
        condition: 'excellent',
        noKnownDefects: true,
        measurements: { chestWidthCm: 54, lengthCm: 68 },
        priceAgorot: opts.listingType === 'donation' ? 0 : 8000,
        fulfillmentOptions: opts.fulfillmentOptions ?? ['shop_pickup', 'courier_delivery'],
        area: 'جنين',
      }),
    });
    expect(createRes.status).toBe(201);
    const { listing } = (await createRes.json()) as { listing: { id: string; moderationStatus: string } };

    if (listing.moderationStatus === 'pending_review') {
      const modRes = await app.request(`/api/admin/moderation/listings/${listing.id}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ decision: 'approve', note: 'مقبول' }),
      });
      expect(modRes.status).toBe(200);
    }

    return listing.id;
  }

  it('enforces phone verification gate and executes full private donation lifecycle without orders or leaks (MVP #4 & #9)', async () => {
    const { app, bundle } = setupApp();

    const admin = await verifyUser(app, '0599000001', 'إدارة التبرعات');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const donor = await verifyUser(app, '0599000002', 'أم خالد', 'جنين');
    const reqA = await verifyUser(app, '0599000003', 'سلمى', 'قباطية');
    const reqB = await verifyUser(app, '0599000004', 'طارق', 'يعبد');
    const bystander = await verifyUser(app, '0599000005', 'رامي', 'جنين');

    // Guest is blocked from donation discovery and requests
    expect((await app.request('/api/donations/listings')).status).toBe(403);
    expect((await app.request('/api/donations/mine')).status).toBe(403);

    const donationListingId = await publishApprovedListing(app, admin.cookie, donor.cookie, {
      listingType: 'donation',
      titleAr: 'معطف شتوي دافئ للتبرع',
    });

    // Verified discovery shows free item (₪0, 0% commission) and zero applicant counts
    const discRes = await app.request('/api/donations/listings?q=معطف', {
      headers: { Cookie: reqA.cookie },
    });
    expect(discRes.status).toBe(200);
    const discBody = (await discRes.json()) as { items: Array<Record<string, unknown>> };
    expect(discBody.items).toHaveLength(1);
    const item = discBody.items[0]!;
    expect(item.id).toBe(donationListingId);
    expect(item.itemPriceAgorot).toBe(0);
    expect(item.platformCommissionAgorot).toBe(0);
    expect(item.quotedDeliveryFeeAgorot).toBe(2000);
    expect(item).not.toHaveProperty('applicants');
    expect(item).not.toHaveProperty('applicantCount');
    expect(item).not.toHaveProperty('requests');

    // Donor cannot request their own donation
    const ownReqRes = await app.request(`/api/donations/listings/${donationListingId}/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: donor.cookie },
      body: JSON.stringify({ fulfillmentMethod: 'shop_pickup' }),
    });
    expect(ownReqRes.status).toBe(400);

    // Requester A requests free shop pickup (no explanation of need required)
    const reqARes = await app.request(`/api/donations/listings/${donationListingId}/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: reqA.cookie },
      body: JSON.stringify({ fulfillmentMethod: 'shop_pickup' }),
    });
    expect(reqARes.status).toBe(201);
    const reqABody = (await reqARes.json()) as {
      request: { id: string; deliveryFeeAgorot: number; itemPriceAgorot: number; platformCommissionAgorot: number };
    };
    expect(reqABody.request.itemPriceAgorot).toBe(0);
    expect(reqABody.request.platformCommissionAgorot).toBe(0);
    expect(reqABody.request.deliveryFeeAgorot).toBe(0);

    // Duplicate active request by same user is blocked
    const dupRes = await app.request(`/api/donations/listings/${donationListingId}/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: reqA.cookie },
      body: JSON.stringify({ fulfillmentMethod: 'shop_pickup' }),
    });
    expect(dupRes.status).toBe(409);

    // Requester B requests recipient-paid delivery (₪20)
    const reqBRes = await app.request(`/api/donations/listings/${donationListingId}/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: reqB.cookie },
      body: JSON.stringify({
        fulfillmentMethod: 'recipient_paid_delivery',
        deliveryArea: 'يعبد',
        deliveryLandmark: 'قرب البلدية القديمة',
        deliveryPhone: '0599223344',
        noteAr: 'يمكنني الاستلام مساءً',
      }),
    });
    expect(reqBRes.status).toBe(201);
    const reqBBody = (await reqBRes.json()) as { request: { id: string; deliveryFeeAgorot: number } };
    expect(reqBBody.request.deliveryFeeAgorot).toBe(2000);

    // Privacy check: Requester A cannot see Requester B or applicant count anywhere
    const reqAMine = (await (
      await app.request('/api/donations/mine', { headers: { Cookie: reqA.cookie } })
    ).json()) as { myRequests: Array<Record<string, unknown>> };
    expect(JSON.stringify(reqAMine)).not.toContain('طارق');
    expect(JSON.stringify(reqAMine)).not.toContain(reqBBody.request.id);

    // Privacy check: Donor sees private requests without phone numbers or real names
    const donorMine = (await (
      await app.request('/api/donations/mine', { headers: { Cookie: donor.cookie } })
    ).json()) as {
      myDonationListings: Array<{ id: string; requests: Array<Record<string, unknown>> }>;
    };
    expect(donorMine.myDonationListings[0]!.requests).toHaveLength(2);
    expect(JSON.stringify(donorMine)).not.toContain('0599000003');
    expect(JSON.stringify(donorMine)).not.toContain('970599000003');

    // Non-donor cannot select a recipient
    const rogueSelect = await app.request(`/api/donations/requests/${reqABody.request.id}/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bystander.cookie },
      body: JSON.stringify({}),
    });
    expect(rogueSelect.status).toBe(403);

    // Donor privately selects Requester B (recipient-paid delivery)
    const selectRes = await app.request(`/api/donations/requests/${reqBBody.request.id}/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: donor.cookie },
      body: JSON.stringify({ donorNoteAr: 'القطعة جاهزة للتسليم عبر شركة التوصيل غداً' }),
    });
    expect(selectRes.status).toBe(200);

    // Listing is now privately reserved and disappears from discovery & bystander detail
    const afterReserveDisc = (await (
      await app.request('/api/donations/listings', { headers: { Cookie: bystander.cookie } })
    ).json()) as { items: unknown[] };
    expect(afterReserveDisc.items).toHaveLength(0);

    const bystanderDetail = await app.request(`/api/donations/listings/${donationListingId}`, {
      headers: { Cookie: bystander.cookie },
    });
    expect(bystanderDetail.status).toBe(404);

    // Requester A's request is quietly declined without leaking Requester B's identity or donorNoteAr
    const reqAAfter = (await (
      await app.request('/api/donations/mine', { headers: { Cookie: reqA.cookie } })
    ).json()) as { myRequests: Array<{ status: string; donorNoteAr: string | null }> };
    expect(reqAAfter.myRequests[0]!.status).toBe('declined');
    expect(reqAAfter.myRequests[0]!.donorNoteAr).toBeNull();
    expect(JSON.stringify(reqAAfter)).not.toContain('طارق');

    // Requester B sees selected status and donor's private handover note
    const reqBAfter = (await (
      await app.request('/api/donations/mine', { headers: { Cookie: reqB.cookie } })
    ).json()) as { myRequests: Array<{ status: string; donorNoteAr: string | null }> };
    expect(reqBAfter.myRequests[0]!.status).toBe('selected');
    expect(reqBAfter.myRequests[0]!.donorNoteAr).toContain('جاهزة للتسليم');

    // Donor confirms handover & closes listing
    const completeRes = await app.request(
      `/api/donations/requests/${reqBBody.request.id}/complete`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: donor.cookie },
        body: JSON.stringify({ handoverNoteAr: 'تم التسليم بنجاح' }),
      },
    );
    expect(completeRes.status).toBe(200);
    const detailPath = '/api/donations/listings/' + donationListingId;
    const detail = await app.request(detailPath, { headers: { Cookie: reqB.cookie } });
    const { item: completedItem } = await detail.json() as { item: { photos: { thumbUrl: string }[] } };
    const photo = completedItem.photos[0]!.thumbUrl;
    expect((await app.request(photo, { headers: { Cookie: reqB.cookie } })).status).toBe(200);
    expect((await app.request(detailPath, { headers: { Cookie: reqA.cookie } })).status).toBe(404);
    expect((await app.request(photo, { headers: { Cookie: reqA.cookie } })).status).toBe(404);

    // Listing is archived and variant stock is zeroed
    const listingRow = bundle.sqlite
      .prepare(`SELECT moderation_status FROM listings WHERE id = ?`)
      .get(donationListingId) as { moderation_status: string };
    expect(listingRow.moderation_status).toBe('archived');

    // Lifecycle is strictly independent of orders, ledger, and public sales counts
    const ordersCount = (
      bundle.sqlite.prepare(`SELECT COUNT(*) AS cnt FROM orders`).get() as { cnt: number }
    ).cnt;
    const ledgerCount = (
      bundle.sqlite.prepare(`SELECT COUNT(*) AS cnt FROM ledger_entries`).get() as { cnt: number }
    ).cnt;
    const donorSales = (
      bundle.sqlite
        .prepare(`SELECT completed_sales_count FROM users WHERE id = ?`)
        .get(donor.userId) as { completed_sales_count: number }
    ).completed_sales_count;
    expect(ordersCount).toBe(0);
    expect(ledgerCount).toBe(0);
    expect(donorSales).toBe(0);

    // Admin summary returns strictly anonymized aggregates
    expect(
      (await app.request('/api/admin/donations/summary', { headers: { Cookie: bystander.cookie } }))
        .status,
    ).toBe(403);
    const summaryRes = await app.request('/api/admin/donations/summary', {
      headers: { Cookie: admin.cookie },
    });
    expect(summaryRes.status).toBe(200);
    const summaryBody = (await summaryRes.json()) as {
      summary: {
        activeDonationListings: number;
        reservedDonationListings: number;
        completedDonations: number;
        participatingDonorsCount: number;
        freePickupCompletedCount: number;
        recipientPaidDeliveryCompletedCount: number;
      };
    };
    expect(summaryBody.summary).toEqual({
      activeDonationListings: 0,
      reservedDonationListings: 0,
      completedDonations: 1,
      participatingDonorsCount: 1,
      freePickupCompletedCount: 0,
      recipientPaidDeliveryCompletedCount: 1,
    });
    expect(JSON.stringify(summaryBody)).not.toContain('طارق');
    expect(JSON.stringify(summaryBody)).not.toContain('أم خالد');
  });

  it('supports releasing a reservation, blocks contact info, rejects sale listings, and honors 30-day expiry', async () => {
    const { app, bundle, advanceDays } = setupApp();

    const admin = await verifyUser(app, '0599100001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const donor = await verifyUser(app, '0599100002', 'أبو عمر');
    const reqA = await verifyUser(app, '0599100003', 'هديل');
    const reqB = await verifyUser(app, '0599100004', 'منى');

    const donationId = await publishApprovedListing(app, admin.cookie, donor.cookie, {
      listingType: 'donation',
      titleAr: 'قميص قطني للتبرع',
      fulfillmentOptions: ['shop_pickup'],
    });
    const saleId = await publishApprovedListing(app, admin.cookie, donor.cookie, {
      listingType: 'sale',
      titleAr: 'جاكيت للبيع التجاري',
    });

    // Rejects requesting a commercial sale listing as a donation
    const saleReq = await app.request(`/api/donations/listings/${saleId}/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: reqA.cookie },
      body: JSON.stringify({ fulfillmentMethod: 'shop_pickup' }),
    });
    expect(saleReq.status).toBe(400);

    // Rejects delivery when listing only supports shop_pickup
    const badFulfill = await app.request(`/api/donations/listings/${donationId}/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: reqA.cookie },
      body: JSON.stringify({ fulfillmentMethod: 'recipient_paid_delivery' }),
    });
    expect(badFulfill.status).toBe(400);

    // Blocks contact-sharing inside private notes
    const contactReq = await app.request(`/api/donations/listings/${donationId}/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: reqA.cookie },
      body: JSON.stringify({
        fulfillmentMethod: 'shop_pickup',
        noteAr: 'تواصل معي على واتساب 0599123456',
      }),
    });
    expect(contactReq.status).toBe(400);
    expect(((await contactReq.json()) as { code: string }).code).toBe('CONTACT_SHARING_BLOCKED');

    // Valid request -> select -> release -> re-appears in discovery
    const r1 = (await (
      await app.request(`/api/donations/listings/${donationId}/requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: reqA.cookie },
        body: JSON.stringify({ fulfillmentMethod: 'shop_pickup' }),
      })
    ).json()) as { request: { id: string } };

    expect(
      (
        await app.request(`/api/donations/requests/${r1.request.id}/select`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: donor.cookie },
          body: JSON.stringify({}),
        })
      ).status,
    ).toBe(200);

    expect(
      (
        await app.request(`/api/donations/requests/${r1.request.id}/release`, {
          method: 'POST',
          headers: { Cookie: donor.cookie },
        })
      ).status,
    ).toBe(200);

    const reopenedDisc = (await (
      await app.request('/api/donations/listings', { headers: { Cookie: reqB.cookie } })
    ).json()) as { items: Array<{ id: string }> };
    expect(reopenedDisc.items.map((i) => i.id)).toContain(donationId);

    // After 31 days, donation listing expires and cannot be discovered or requested
    advanceDays(31);
    const reqBFresh = await verifyUser(app, '0599100004', 'منى');
    const expiredDisc = (await (
      await app.request('/api/donations/listings', { headers: { Cookie: reqBFresh.cookie } })
    ).json()) as { items: unknown[] };
    expect(expiredDisc.items).toHaveLength(0);

    const expiredReq = await app.request(`/api/donations/listings/${donationId}/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: reqBFresh.cookie },
      body: JSON.stringify({ fulfillmentMethod: 'shop_pickup' }),
    });
    expect(expiredReq.status).toBe(409);
  });

  it('auto-declines stray pending donation requests on handover, blocks re-resolving reports, and blocks renewing fully reserved stock', async () => {
    const { resolveListingReport } = await import('../../src/server/services/listing-service');
    const { app, bundle } = setupApp();

    const admin = await verifyUser(app, '0599200001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const donor = await verifyUser(app, '0599200002', 'متبرع');
    const recipient1 = await verifyUser(app, '0599200003', 'مستلم أول');
    const recipient2 = await verifyUser(app, '0599200004', 'مستلم ثاني');

    const donationId = await publishApprovedListing(app, admin.cookie, donor.cookie, {
      listingType: 'donation',
      titleAr: 'كنزة للتبرع المتعدد',
      fulfillmentOptions: ['shop_pickup'],
    });

    const r1 = (await (await app.request(`/api/donations/listings/${donationId}/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: recipient1.cookie },
      body: JSON.stringify({ fulfillmentMethod: 'shop_pickup' }),
    })).json()) as { request: { id: string } };
    const r2 = (await (await app.request(`/api/donations/listings/${donationId}/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: recipient2.cookie },
      body: JSON.stringify({ fulfillmentMethod: 'shop_pickup' }),
    })).json()) as { request: { id: string } };

    expect((await app.request(`/api/donations/requests/${r1.request.id}/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: donor.cookie },
      body: JSON.stringify({}),
    })).status).toBe(200);

    // Simulate a concurrent/legacy pending request surviving selection.
    bundle.sqlite.prepare("UPDATE donation_requests SET status = 'pending' WHERE id = ?").run(r2.request.id);

    expect((await app.request(`/api/donations/requests/${r1.request.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: donor.cookie },
      body: JSON.stringify({ handoverNoteAr: 'تم التسليم للمستلم الأول' }),
    })).status).toBe(200);

    const r2Status = bundle.sqlite.prepare('SELECT status FROM donation_requests WHERE id = ?').pluck().get(r2.request.id);
    expect(r2Status).toBe('declined');
    const delRes = await app.request('/api/auth/account', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Cookie: recipient2.cookie },
      body: JSON.stringify({ confirm: true }),
    });
    expect(delRes.status).toBe(200);

    // Sale listing report cannot be resolved twice.
    const saleId = await publishApprovedListing(app, admin.cookie, donor.cookie, {
      listingType: 'sale',
      titleAr: 'معطف محجوز',
    });
    const repRes = await app.request(`/api/listings/${saleId}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: recipient1.cookie },
      body: JSON.stringify({ reason: 'misleading_condition', details: 'بلاغ تجريبي أول.' }),
    });
    expect(repRes.status).toBe(201);
    const { reportId } = (await repRes.json()) as { reportId: string };
    expect(resolveListingReport({ db: bundle.db, sqlite: bundle.sqlite }, {
      reportId, reviewerId: admin.userId, resolution: 'dismissed', note: 'مقبول',
    }).ok).toBe(true);
    const secondResolve = resolveListingReport({ db: bundle.db, sqlite: bundle.sqlite }, {
      reportId, reviewerId: admin.userId, resolution: 'action_taken', note: 'تكرار', archiveListing: true,
    });
    expect(secondResolve).toMatchObject({ ok: false, status: 409 });

    // renewSellerListing fails with 400 when stock is 1 and actively reserved.
    const variantRow = bundle.sqlite
      .prepare('SELECT id FROM listing_variants WHERE listing_id = ? LIMIT 1')
      .get(saleId) as { id: string };
    const checkoutRes = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: recipient1.cookie },
      body: JSON.stringify({
        fulfillmentMethod: 'shop_pickup',
        items: [{ listingId: saleId, variantId: variantRow.id, quantity: 1 }],
      }),
    });
    expect(checkoutRes.status).toBe(201);
    const renewRes = await app.request(`/api/seller/listings/${saleId}/renew`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: donor.cookie },
      body: JSON.stringify({ confirmStockAvailable: true }),
    });
    expect(renewRes.status).toBe(400);
  });
});
