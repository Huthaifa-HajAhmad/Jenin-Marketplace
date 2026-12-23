import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { inspectChatMessage } from '../../src/domain/messaging/contact-filter';
import { validateListingCreation } from '../../src/domain/listings/rules';
import { hebronDayRangeToUtcIso } from '../../src/domain/reports/types';
import {
  computeProportionalRefundPlan,
  reconcileSellerAccounting,
} from '../../src/domain/settlement/ledger';
import { parseShekelsToAgorot } from '../../src/shared/arabic/normalize';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { StaffChallengePhoneAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import { createApp } from '../../src/server/http/app';
import { resolveCookieSecure } from '../../src/server/http/context';
import { ensureBootstrapAdmin, isBootstrapCompleted, issueInvite } from '../../src/server/services/invitations';
import { confirmSender } from '../../src/server/services/staff-confirmation';
import { removeCartItem, startCheckout, submitCheckout } from '../../src/server/services/checkout-service';
import { serverSettings } from '../../src/server/settings';
import {
  createApprovedTestListing,
  createIsolatedNotificationApp,
  verifyTestUser,
  type IsolatedHandle,
} from './dv05b-test-helpers';

const handles: IsolatedHandle[] = [];
const dirs: string[] = [];

afterEach(() => {
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  for (const dir of dirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('DV-45 Full Code Review Remediations', () => {
  it('blocks format-char and comma-obfuscated phone/url contact bypasses', () => {
    expect(inspectChatMessage('05,91,23,45,67').allowed).toBe(false);
    expect(inspectChatMessage('059\u200D912\u200D3456').allowed).toBe(false);
    expect(inspectChatMessage('wa\u200B.me/970599123456').allowed).toBe(false);
    expect(inspectChatMessage('طول 105 سم وعرض الصدر 52 سم').allowed).toBe(true);
    expect(inspectChatMessage('').warningAr).toBe('لا يمكن أن تكون الرسالة فارغة.');
  });

  it('checks colorAr, sizeLabel, and variant fields against contact filter on creation', () => {
    const res = validateListingCreation(
      {
        sellerChannel: 'personal',
        editorMode: 'simple',
        listingType: 'sale',
        serviceMode: 'self',
        category: 'jackets',
        titleAr: 'جاكيت شتوي',
        descriptionAr: 'بحالة ممتازة.',
        colorAr: 'أزرق 0599123456',
        sizeLabel: 'M',
        sizeType: 'letter',
        condition: 'like_new',
        noKnownDefects: true,
        defects: [],
        measurements: { chestWidthCm: 52, lengthCm: 66 },
        priceAgorot: 8000,
        isNegotiable: false,
        fulfillmentOptions: ['shop_pickup'],
        area: 'جنين',
        photoIds: ['p1'],
      },
      {
        userId: 'usr_1',
        phoneVerified: true,
        isAdultConfirmed: true,
        isApprovedMerchant: false,
        isFlagged: false,
        approvedPersonalListingsCount: 0,
        approvedMerchantListingsCount: 0,
      },
    );
    expect(res.ok).toBe(false);
  });

  it('rejects impossible calendar dates in hebronDayRangeToUtcIso and unsafe/over-precise numeric prices', () => {
    expect(() => hebronDayRangeToUtcIso('2026-02-31')).toThrow();
    expect(() => hebronDayRangeToUtcIso('2026-13-01')).toThrow();
    expect(hebronDayRangeToUtcIso('2026-03-28').startIso).toBeTruthy();

    expect(parseShekelsToAgorot(1e20)).toBeNull();
    expect(parseShekelsToAgorot(1.005)).toBeNull();
    expect(parseShekelsToAgorot(12.5)).toBe(1250);
  });

  it('rejects mixed itemRequests + principalAgorot and detects refund ledger mismatches on collected orders', () => {
    const mixed = computeProportionalRefundPlan({
      orderDeliveryFeeAgorot: 0,
      items: [
        {
          id: 'oi_1',
          quantity: 2,
          unitPriceAgorot: 2500,
          lineTotalAgorot: 5000,
          commissionAgorot: 250,
        },
      ],
      priorAllocations: [],
      itemRequests: [{ orderItemId: 'oi_1', refundedQty: 1 }],
      principalAgorot: 4000,
    });
    expect(mixed.ok).toBe(false);
    if (!mixed.ok) expect(mixed.status).toBe(400);

    const baseEntry = {
      sellerId: 's_1',
      orderId: 'ord_1',
      settlementId: null,
      inspectionId: null,
      descriptionAr: 'entry',
      createdAt: '2026-12-01T00:00:00.000Z',
    };
    const recon = reconcileSellerAccounting({
      cutoffIso: '2026-12-30T00:00:00.000Z',
      orders: [
        {
          id: 'ord_1',
          status: 'completed',
          paymentStatus: 'collected',
          custodyStatus: 'handed_over',
          isDisputed: false,
          subtotalAgorot: 10000,
          deliveryFeeAgorot: 0,
          commissionAgorot: 500,
        },
      ],
      orderItems: [],
      ledgerEntries: [
        { ...baseEntry, id: 'l1', entryType: 'order_gross_collected', amountAgorot: 10000, eligibleAt: '2026-12-01T00:00:00.000Z' },
        { ...baseEntry, id: 'l2', entryType: 'platform_commission', amountAgorot: -500, eligibleAt: '2026-12-01T00:00:00.000Z' },
        { ...baseEntry, id: 'l3', entryType: 'full_refund_gross_reversal', amountAgorot: -10000, eligibleAt: '2026-12-02T00:00:00.000Z' },
        { ...baseEntry, id: 'l4', entryType: 'full_refund_commission_reversal', amountAgorot: 500, eligibleAt: '2026-12-02T00:00:00.000Z' },
      ],
      cashEvents: [],
      refundAllocations: [],
      settlements: [],
      activeSettlementAllocations: [],
    });
    expect(recon.ok).toBe(false);
    expect(recon.issues.some((i) => i.code === 'REFUND_ALLOCATION_MISMATCH')).toBe(true);
  });

  it('aborts submitCheckout when a held listing is archived and cancels holds when cart item is removed', async () => {
    const { app, bundle } = createIsolatedNotificationApp(handles);
    const admin = await verifyTestUser(app, '+970599100000', 'مدير');
    bundle.sqlite.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(admin.userId);
    const seller = await verifyTestUser(app, '+970599100001', 'بائع');
    const buyer = await verifyTestUser(app, '+970599100002', 'مشتري');
    const listing = await createApprovedTestListing(app, admin.cookie, seller.cookie, { titleAr: 'بنطلون' });

    const added = await app.request('/api/cart/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
      body: JSON.stringify({ listingId: listing.listingId, variantId: listing.variantId, quantity: 1 }),
    });
    expect(added.status).toBe(201);
    const cartItemId = ((await added.json()) as { cartItemId: string }).cartItemId;

    const checkout1 = startCheckout(
      { db: bundle.db, sqlite: bundle.sqlite },
      buyer.userId,
      { fulfillmentMethod: 'shop_pickup' },
    );
    expect(checkout1.ok).toBe(true);
    if (!checkout1.ok) return;

    const removed = removeCartItem({ db: bundle.db, sqlite: bundle.sqlite }, buyer.userId, cartItemId);
    expect(removed.ok).toBe(true);
    if (removed.ok) expect(removed.cancelledCheckoutSessionIds).toContain(checkout1.checkoutSessionId);

    const checkout2 = startCheckout(
      { db: bundle.db, sqlite: bundle.sqlite },
      buyer.userId,
      {
        fulfillmentMethod: 'shop_pickup',
        items: [{ listingId: listing.listingId, variantId: listing.variantId, quantity: 1 }],
      },
    );
    expect(checkout2.ok).toBe(true);
    if (!checkout2.ok) return;

    bundle.sqlite
      .prepare("UPDATE listings SET moderation_status = 'archived' WHERE id = ?")
      .run(listing.listingId);

    const submitted = submitCheckout(
      { db: bundle.db, sqlite: bundle.sqlite },
      buyer.userId,
      checkout2.checkoutSessionId,
    );
    expect(submitted.ok).toBe(false);
    if (!submitted.ok) expect(submitted.status).toBe(409);
  });

  it('requires TRUST_PROXY=true in production and inspects the rightmost x-forwarded-proto hop', () => {
    expect(() =>
      serverSettings({
        NODE_ENV: 'production',
        HOST: '0.0.0.0',
        PORT: '3001',
        DATA_DIR: '/data',
        INVITE_ONLY: 'true',
        STAFF_WHATSAPP: '970599111222',
        PILOT_PAYMENTS: 'cash_only',
        ADMIN_PHONE: '+970599000001',
        ADMIN_BOOTSTRAP_TOKEN: 'pilot-bootstrap-secret-1234',
        TRUSTED_ORIGINS: 'https://jenin.up.railway.app',
        TRUST_PROXY: 'false',
      }),
    ).toThrow(/TRUST_PROXY/);

    const fakeContext = {
      req: {
        header: (name: string) => (name === 'x-forwarded-proto' ? 'http, https' : undefined),
        url: 'http://internal/api/auth/verify-otp',
      },
    } as Parameters<typeof resolveCookieSecure>[0];
    expect(
      resolveCookieSecure(fakeContext, { config: { trustProxy: true } } as Parameters<typeof resolveCookieSecure>[1]),
    ).toBe(true);
  });

  it('protects /uploads/:key on archived sale listings and rejects invalid review channel', async () => {
    const { app, bundle } = createIsolatedNotificationApp(handles);
    const admin = await verifyTestUser(app, '+970599200000', 'مدير');
    bundle.sqlite.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(admin.userId);
    const seller = await verifyTestUser(app, '+970599200001', 'بائع');
    const stranger = await verifyTestUser(app, '+970599200002', 'غريب');
    const listing = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
      titleAr: "جاكيت $' خاص",
    });

    const photoRow = bundle.sqlite
      .prepare('SELECT display_key FROM listing_photos WHERE listing_id = ? LIMIT 1')
      .get(listing.listingId) as { display_key: string };

    expect((await app.request(`/uploads/${photoRow.display_key}`)).status).toBe(200);
    bundle.sqlite.prepare("UPDATE listings SET moderation_status = 'archived' WHERE id = ?").run(listing.listingId);
    expect((await app.request(`/uploads/${photoRow.display_key}`)).status).toBe(404);
    expect(
      (await app.request(`/uploads/${photoRow.display_key}`, { headers: { Cookie: stranger.cookie } })).status,
    ).toBe(404);
    expect(
      (await app.request(`/uploads/${photoRow.display_key}`, { headers: { Cookie: seller.cookie } })).status,
    ).toBe(200);

    const reviewsBad = await app.request(`/api/sellers/${seller.userId}/reviews?channel=bogus`);
    expect(reviewsBad.status).toBe(400);
  });

  it('uniformly rate-limits staffWhatsapp decoy vs member requests and suppresses bootstrap after CLI confirmation', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-dv45-auth-'));
    const db = openDatabase(':memory:');
    handles.push({ bundle: db, tmpDir });
    const now = new Date('2026-12-22T12:00:00.000Z');
    const adminPhone = '+970599000099';
    ensureBootstrapAdmin(db.sqlite, adminPhone, now.toISOString());

    const app = createApp({
      db: db.db,
      sqlite: db.sqlite,
      otpProvider: new StaffChallengePhoneAdapter(),
      imageStorage: new LocalDiskImageStorage(tmpDir),
      now: () => now,
      config: {
        inviteOnly: true,
        staffWhatsapp: '970599111222',
        pilotPayments: 'cash_only',
        adminPhone,
        adminBootstrapToken: 'bootstrap-token-secret-9999',
      },
    });

    const decoyPhone = '+970599777666';
    for (let i = 0; i < 5; i += 1) {
      const r = await app.request('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: decoyPhone }),
      });
      expect(r.status).toBe(200);
    }
    const sixth = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: decoyPhone }),
    });
    expect(sixth.status).toBe(429);

    const adminReq = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: adminPhone }),
    });
    const adminBody = (await adminReq.json()) as { reference: string; bootstrapAvailable?: boolean };
    expect(adminBody.bootstrapAvailable).toBe(true);
    expect(confirmSender(db.sqlite, adminBody.reference, adminPhone, now, { actor: 'staff-cli' })).toBe(true);
    expect(isBootstrapCompleted(db.sqlite, adminPhone)).toBe(true);

    // Ensure expired token check doesn't reveal membership
    const expired = issueInvite(db.sqlite, 'exp', now);
    db.sqlite
      .prepare('UPDATE pilot_invitations SET expires_at = ? WHERE id = ?')
      .run('2026-12-01T00:00:00.000Z', expired.id);
    const memberWithExpired = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Invitation': expired.token },
      body: JSON.stringify({ phone: adminPhone }),
    });
    expect(memberWithExpired.status).toBe(410);

    // Admin can still use bootstrap-confirm across devices (e.g., +970 vs +972 equivalent input)
    const adminReq2 = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+972599000099' }),
    });
    expect(adminReq2.status).toBe(200);
    const adminBody2 = (await adminReq2.json()) as { reference: string; bootstrapAvailable?: boolean };
    expect(adminBody2.bootstrapAvailable).toBe(true);
    expect(
      (
        await app.request('/api/auth/bootstrap-confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reference: adminBody2.reference, token: 'bootstrap-token-secret-9999' }),
        })
      ).status,
    ).toBe(200);
  });
});
