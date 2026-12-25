import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter, StaffChallengePhoneAdapter } from '../../src/server/adapters/phone-verification';
import { generateVapidKeys, type PushDeliveryProvider, type PushPayload } from '../../src/server/adapters/web-push';
import { restoreBackup } from '../../src/server/backup';
import { openDatabase } from '../../src/server/db/connection';
import { users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { deleteAccount } from '../../src/server/services/account-deletion';
import { getCartGroupedBySeller, startCheckout } from '../../src/server/services/checkout-service';
import { recordBuyerReliabilityEvent } from '../../src/server/services/dispute-reliability';
import { ensureBootstrapAdmin } from '../../src/server/services/invitations';
import { runMaintenance } from '../../src/server/services/maintenance';
import { enqueueNotificationEvent } from '../../src/server/services/notification-queue-service';
import { serverSettings } from '../../src/server/settings';
import { eq } from 'drizzle-orm';
import { createApprovedTestListing, verifyTestUser } from './dv05b-test-helpers';

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
});

function setup(extra?: {
  pushProvider?: PushDeliveryProvider;
  vapidPublicKey?: string;
  maintenanceToken?: string;
  trustProxy?: boolean;
  pilotPayments?: 'cash_only' | 'cash_and_bank' | 'rehearsal';
  clockRef?: { ms: number };
}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-dv49-'));
  const uploadsDir = path.join(tmpDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const bundle = openDatabase(path.join(tmpDir, 'jenin.db'));
  const clockRef = extra?.clockRef ?? { ms: Date.parse('2026-12-23T10:00:00.000Z') };
  const imageStorage = new LocalDiskImageStorage(uploadsDir);
  const app = createApp({
    ...bundle,
    now: () => new Date(clockRef.ms),
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage,
    pushProvider: extra?.pushProvider,
    config: {
      dataDir: tmpDir,
      trustProxy: extra?.trustProxy,
      vapidPublicKey: extra?.vapidPublicKey,
      maintenanceToken: extra?.maintenanceToken,
      pilotPayments: extra?.pilotPayments,
    },
  });
  cleanups.push(() => {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
  return { app, bundle, tmpDir, uploadsDir, imageStorage, clockRef };
}

async function tinyPng(): Promise<Buffer> {
  return sharp({ create: { width: 48, height: 48, channels: 3, background: { r: 60, g: 90, b: 70 } } })
    .png()
    .toBuffer();
}

describe('DV-49..DV-53 Full-stack hardening integration', () => {
  it('sets security headers including HSTS over HTTPS and processes queued notifications on nav-counts', async () => {
    const { app, bundle } = setup({ trustProxy: true });
    const buyer = await verifyTestUser(app, '+970599111001', 'مشترية');

    const health = await app.request('/api/health', { headers: { 'X-Forwarded-Proto': 'https' } });
    expect(health.headers.get('x-content-type-options')).toBe('nosniff');
    expect(health.headers.get('x-frame-options')).toBe('DENY');
    expect(health.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(health.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(health.headers.get('strict-transport-security')).toContain('max-age=');

    const seller = await verifyTestUser(app, '+970599111002', 'بائعة');
    enqueueNotificationEvent(bundle.sqlite, {
      recipientUserId: buyer.userId,
      category: 'messages',
      eventType: 'message_received',
      entityType: 'thread',
      entityId: 'thr_1',
      titleAr: 'رسالة جديدة',
      bodyAr: 'تفاصيل حساسة لا يجب أن تظهر في شاشة القفل',
      actionPath: '/messages?threadId=thr_1',
    });

    const nav = await app.request('/api/nav-counts', { headers: { Cookie: buyer.cookie } });
    expect(nav.status).toBe(200);
    const navJson = (await nav.json()) as { unreadNotifications: number; unreadMessages: number };
    expect(navJson.unreadNotifications).toBe(1);
    expect(navJson.unreadMessages).toBe(1);

    // Incomplete account (isAdultConfirmed = false) gets 403 on nav-counts and staff routes
    bundle.db.update(users).set({ isAdultConfirmed: false, role: 'admin' }).where(eq(users.id, seller.userId)).run();
    expect((await app.request('/api/nav-counts', { headers: { Cookie: seller.cookie } })).status).toBe(403);
    expect((await app.request('/api/admin/moderation/listings', { headers: { Cookie: seller.cookie } })).status).toBe(403);
  });

  it('supports PATCH /api/auth/profile while keeping POST onboarding-only and blocking contacts', async () => {
    const { app } = setup();
    const member = await verifyTestUser(app, '+970599111003', 'اسم قديم');

    const bad = await app.request('/api/auth/profile', {
      method: 'PATCH',
      headers: { Cookie: member.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ aliasName: 'واتساب 0599123456', area: 'يعبد' }),
    });
    expect(bad.status).toBe(400);

    const updated = await app.request('/api/auth/profile', {
      method: 'PATCH',
      headers: { Cookie: member.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ aliasName: 'أم خالد', area: 'قباطية' }),
    });
    expect(updated.status).toBe(200);
    const json = (await updated.json()) as { user: { aliasName: string; area: string } };
    expect(json.user.aliasName).toBe('أم خالد');
    expect(json.user.area).toBe('قباطية');

    const postAgain = await app.request('/api/auth/profile', {
      method: 'POST',
      headers: { Cookie: member.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ aliasName: 'تعديل', area: 'جنين', isAdultConfirmed: true }),
    });
    expect(postAgain.status).toBe(409);
  });

  it('persists bootstrap rate limits in SQLite across fresh app instances', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-rl-'));
    const bundle = openDatabase(path.join(tmpDir, 'jenin.db'));
    cleanups.push(() => {
      bundle.sqlite.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });
    ensureBootstrapAdmin(bundle.sqlite, '+970599000001', '2026-12-23T10:00:00.000Z');
    const makeApp = () =>
      createApp({
        ...bundle,
        now: () => new Date('2026-12-23T10:00:00.000Z'),
        otpProvider: new StaffChallengePhoneAdapter(),
        imageStorage: new LocalDiskImageStorage(path.join(tmpDir, 'uploads')),
        config: {
          inviteOnly: true,
          staffWhatsapp: '970599222333',
          adminPhone: '+970599000001',
          adminBootstrapToken: 'bootstrap-secret-123456',
          trustProxy: true,
        },
      });
    const app1 = makeApp();
    for (let i = 0; i < 5; i += 1) {
      const r = await app1.request('/api/auth/bootstrap-confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.10' },
        body: JSON.stringify({ reference: 'otp_wrong_ref', token: 'wrong-token-value' }),
      });
      expect(r.status).toBe(403);
    }
    // Brand-new app instance reading the same SQLite DB must still enforce the 429 limit.
    const app2 = makeApp();
    const blocked = await app2.request('/api/auth/bootstrap-confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.10' },
      body: JSON.stringify({ reference: 'otp_wrong_ref', token: 'wrong-token-value' }),
    });
    expect(blocked.status).toBe(429);
  });

  it('downloads a verified .tar.gz backup with uploads, restores it, and purges old orphan photos', async () => {
    const clockRef = { ms: Date.parse('2026-12-23T10:00:00.000Z') };
    const { app, bundle, tmpDir, uploadsDir, imageStorage } = setup({
      maintenanceToken: 'maint-token-secret-999',
      clockRef,
    });
    const admin = await verifyTestUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyTestUser(app, '+970599111010', 'بائعة');

    const imgBytes = await tinyPng();
    const upload = async () => {
      const fd = new FormData();
      fd.append('file', new File([new Uint8Array(imgBytes)], 'item.png', { type: 'image/png' }));
      const res = await app.request('/api/uploads/garment-photo', {
        method: 'POST',
        headers: { Cookie: seller.cookie },
        body: fd,
      });
      expect(res.status).toBe(201);
      return (await res.json()) as { photoId: string; displayUrl: string; thumbUrl: string };
    };

    const attached = await upload();
    const orphan = await upload();
    const createRes = await app.request('/api/seller/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: seller.cookie },
      body: JSON.stringify({
        photoIds: [attached.photoId],
        sellerChannel: 'personal',
        listingType: 'sale',
        serviceMode: 'self',
        category: 'trousers',
        titleAr: 'قميص للنسخ الاحتياطي',
        descriptionAr: 'قطعة نظيفة جدا بحالة ممتازة ومقاس واضح',
        colorAr: 'أزرق',
        sizeLabel: 'M',
        sizeType: 'letter',
        condition: 'like_new',
        noKnownDefects: true,
        measurements: { waistCm: 40, inseamCm: 78, lengthCm: 102 },
        priceAgorot: 12000,
        fulfillmentOptions: ['shop_pickup'],
        area: 'جنين',
      }),
    });
    expect(createRes.status).toBe(201);
    const { listing: createdListing } = (await createRes.json()) as { listing: { id: string } };
    const approveRes = await app.request(`/api/admin/moderation/listings/${createdListing.id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ decision: 'approve', note: 'موافق' }),
    });
    expect(approveRes.status).toBe(200);

    // Full .tar.gz backup includes jenin.db + uploads + manifest and restores cleanly
    const backupRes = await app.request('/api/admin/backup', { headers: { Cookie: admin.cookie } });
    expect(backupRes.status).toBe(200);
    expect(backupRes.headers.get('content-type')).toBe('application/gzip');
    const archivePath = path.join(tmpDir, 'full.tar.gz');
    fs.writeFileSync(archivePath, Buffer.from(await backupRes.arrayBuffer()));
    const restoredDir = path.join(tmpDir, 'restored');
    await restoreBackup(archivePath, restoredDir);
    expect(fs.existsSync(path.join(restoredDir, 'jenin.db'))).toBe(true);
    const attachedDisplayKey = attached.displayUrl.replace('/uploads/', '');
    expect(fs.existsSync(path.join(restoredDir, 'uploads', attachedDisplayKey))).toBe(true);

    // Advance 25 hours and trigger maintenance with Bearer token
    clockRef.ms += 25 * 60 * 60 * 1000;
    const maintRes = await app.request('/api/admin/maintenance/run', {
      method: 'POST',
      headers: { Authorization: 'Bearer maint-token-secret-999' },
    });
    expect(maintRes.status).toBe(200);
    const maintJson = (await maintRes.json()) as { purgedOrphanPhotos: number };
    expect(maintJson.purgedOrphanPhotos).toBe(1);

    const orphanKey = orphan.displayUrl.replace('/uploads/', '');
    expect(fs.existsSync(path.join(uploadsDir, orphanKey))).toBe(false);
    expect(fs.existsSync(path.join(uploadsDir, attachedDisplayKey))).toBe(true);
    expect(await imageStorage.get(attachedDisplayKey)).not.toBeNull();
  });

  it('enforces persistent hourly per-user upload rate limits', async () => {
    const { app } = setup();
    const seller = await verifyTestUser(app, '+970599111019', 'بائعة رفع');
    const img = await tinyPng();
    const fd = () => {
      const f = new FormData();
      f.append('file', new File([new Uint8Array(img)], 'p.png', { type: 'image/png' }));
      return f;
    };
    for (let i = 0; i < 40; i += 1) {
      const r = await app.request('/api/uploads/garment-photo', {
        method: 'POST',
        headers: { Cookie: seller.cookie },
        body: fd(),
      });
      expect(r.status).toBe(201);
    }
    expect(
      (await app.request('/api/uploads/garment-photo', { method: 'POST', headers: { Cookie: seller.cookie }, body: fd() })).status,
    ).toBe(429);
  }, 20_000);

  it('parses env config, sends lock-screen-only Web Push, and enforces Q29 reliability', async () => {
    const vapid = generateVapidKeys();
    const parsed = serverSettings({
      DEFAULT_PARCEL_DELIVERY_FEE_AGOROT: '2500',
      DEFAULT_BANK_TRANSFER_FEE_AGOROT: '300',
      INSPECTION_DECISION_HOURS: '48',
      INSPECTION_COMPLETION_HOURS: '96',
      ACCEPTED_OFFER_CHECKOUT_HOURS: '24',
      RETURN_WINDOW_HOURS: '72',
      VAPID_PUBLIC_KEY: vapid.publicKey,
      VAPID_PRIVATE_KEY: vapid.privateKey,
      VAPID_SUBJECT: 'mailto:ops@example.com',
      MAINTENANCE_TOKEN: 'maint-token-12345678',
    });
    expect(parsed.defaultParcelDeliveryFeeAgorot).toBe(2500);
    expect(parsed.returnWindowHours).toBe(72);

    expect(() => serverSettings({ VAPID_PUBLIC_KEY: vapid.publicKey })).toThrow(/VAPID/);

    const sent: PushPayload[] = [];
    const mockPush: PushDeliveryProvider = {
      async send(sub, payload) {
        sent.push(payload);
        return sub.endpoint.includes('dead') ? { ok: false, status: 410, gone: true } : { ok: true, status: 201 };
      },
    };
    const { app, bundle, imageStorage } = setup({
      pushProvider: mockPush,
      vapidPublicKey: vapid.publicKey,
      pilotPayments: 'cash_only',
    });
    const admin = await verifyTestUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const buyer = await verifyTestUser(app, '+970599111020', 'مشترية');
    const seller = await verifyTestUser(app, '+970599111021', 'بائعة');

    // Web Push subscriptions & lock-screen-only payload
    const cryptoMod = await import('node:crypto');
    const ua = cryptoMod.createECDH('prime256v1');
    ua.generateKeys();
    const p256dh = ua.getPublicKey(null, 'uncompressed').toString('base64url');
    const auth = cryptoMod.randomBytes(16).toString('base64url');

    expect(
      (await app.request('/api/notifications/push-subscriptions', {
        method: 'POST',
        headers: { Cookie: buyer.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/live', keys: { p256dh, auth } }),
      })).status,
    ).toBe(201);
    expect(
      (await app.request('/api/notifications/push-subscriptions', {
        method: 'POST',
        headers: { Cookie: buyer.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/dead', keys: { p256dh, auth } }),
      })).status,
    ).toBe(201);

    enqueueNotificationEvent(bundle.sqlite, {
      recipientUserId: buyer.userId,
      category: 'donations',
      eventType: 'donation_private_update',
      entityType: 'donation',
      entityId: 'don_1',
      titleAr: 'تفاصيل تبرع حساسة جداً',
      bodyAr: 'عباية خاصة لعائلة محددة',
      actionPath: '/donations?tab=mine',
    });
    await runMaintenance({ db: bundle.db, sqlite: bundle.sqlite, imageStorage, pushProvider: mockPush });
    expect(sent.length).toBe(2);
    expect(sent[0]!.body).not.toContain('عباية خاصة');
    expect(bundle.sqlite.prepare('SELECT COUNT(*) FROM push_subscriptions').pluck().get()).toBe(1);

    // Account deletion clears remaining push subscriptions
    expect(deleteAccount(bundle.sqlite, buyer.userId, new Date().toISOString())).toBe(true);
    expect(bundle.sqlite.prepare('SELECT COUNT(*) FROM push_subscriptions').pluck().get()).toBe(0);

    // Q29 reliability enforcement on non-pickup checkout (2 vs 3 unjustified refusals)
    const buyer2 = await verifyTestUser(app, '+970599111022', 'مشترية 2');
    const listing = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
      titleAr: 'جاكيت اختباري',
      fulfillmentOptions: ['shop_pickup', 'courier_delivery'],
    });
    const item = [{ listingId: listing.listingId, variantId: listing.variantId, quantity: 1 }];

    for (let i = 0; i < 2; i += 1) {
      recordBuyerReliabilityEvent(
        { db: bundle.db, sqlite: bundle.sqlite },
        { id: admin.userId, role: 'admin' },
        { buyerId: buyer2.userId, eventType: 'unjustified_refusal', faultSource: 'buyer', notesAr: 'رفض متكرر' },
      );
    }
    const cart2 = getCartGroupedBySeller({ db: bundle.db, sqlite: bundle.sqlite, pilotPayments: 'cash_only' }, buyer2.userId);
    expect(cart2.buyerFulfillmentRestriction.requiresDeliveryPrepayment).toBe(true);
    expect(cart2.buyerFulfillmentRestriction.codRestricted).toBe(false);
    expect(cart2.buyerFulfillmentRestriction.shopPickupOnly).toBe(true);

    const blockedPrepayCashOnly = startCheckout(
      { db: bundle.db, sqlite: bundle.sqlite, pilotPayments: 'cash_only' },
      buyer2.userId,
      { fulfillmentMethod: 'hub_delivery', items: item },
    );
    expect(blockedPrepayCashOnly.ok).toBe(false);
    if (!blockedPrepayCashOnly.ok) expect(blockedPrepayCashOnly.status).toBe(403);

    const allowedPrepayCashAndBank = startCheckout(
      { db: bundle.db, sqlite: bundle.sqlite, pilotPayments: 'cash_and_bank' },
      buyer2.userId,
      { fulfillmentMethod: 'hub_delivery', items: item },
    );
    expect(allowedPrepayCashAndBank.ok).toBe(true);

    // Third unjustified refusal restricts COD under both cash_only and cash_and_bank.
    recordBuyerReliabilityEvent(
      { db: bundle.db, sqlite: bundle.sqlite },
      { id: admin.userId, role: 'admin' },
      { buyerId: buyer2.userId, eventType: 'unjustified_refusal', faultSource: 'buyer', notesAr: 'رفض ثالث' },
    );
    const cart3 = getCartGroupedBySeller({ db: bundle.db, sqlite: bundle.sqlite, pilotPayments: 'cash_and_bank' }, buyer2.userId);
    expect(cart3.buyerFulfillmentRestriction.codRestricted).toBe(true);
    expect(cart3.buyerFulfillmentRestriction.shopPickupOnly).toBe(true);

    for (const mode of ['cash_only', 'cash_and_bank'] as const) {
      const blockedCourier = startCheckout(
        { db: bundle.db, sqlite: bundle.sqlite, pilotPayments: mode },
        buyer2.userId,
        { fulfillmentMethod: 'hub_delivery', items: item },
      );
      expect(blockedCourier.ok).toBe(false);
      if (!blockedCourier.ok) expect(blockedCourier.status).toBe(403);
    }

    const listingPickup = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
      titleAr: 'جاكيت للاستلام من المحل',
      fulfillmentOptions: ['shop_pickup', 'courier_delivery'],
    });
    const allowedPickup = startCheckout({ db: bundle.db, sqlite: bundle.sqlite, pilotPayments: 'cash_only' }, buyer2.userId, {
      fulfillmentMethod: 'shop_pickup',
      items: [{ listingId: listingPickup.listingId, variantId: listingPickup.variantId, quantity: 1 }],
    });
    expect(allowedPickup.ok).toBe(true);
  });
});
