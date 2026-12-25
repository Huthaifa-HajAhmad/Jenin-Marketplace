import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter, StaffChallengePhoneAdapter } from '../../src/server/adapters/phone-verification';
import { generateVapidKeys, type PushDeliveryProvider } from '../../src/server/adapters/web-push';
import { createBackup } from '../../src/server/backup';
import { openDatabase } from '../../src/server/db/connection';
import { users } from '../../src/server/db/schema';
import { createApp } from '../../src/server/http/app';
import { ensureBootstrapAdmin, issueInvite } from '../../src/server/services/invitations';
import { createThrottledMaintenance } from '../../src/server/services/maintenance';
import { enqueueNotificationEvent } from '../../src/server/services/notification-queue-service';
import { purgeOrphanPhotos } from '../../src/server/services/photo-maintenance';
import { purgeExpiredRateLimits, recordRateLimitHit } from '../../src/server/services/rate-limit';
import { confirmSender } from '../../src/server/services/staff-confirmation';
import { serverSettings } from '../../src/server/settings';
import { createApprovedTestListing, verifyTestUser } from './dv05b-test-helpers';

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
});

function setup(extra?: {
  pushProvider?: PushDeliveryProvider;
  vapidPublicKey?: string;
  maintenanceToken?: string;
  returnWindowHours?: number;
  merchantReturnWindowHours?: number;
}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-dv54-'));
  const uploadsDir = path.join(tmpDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const bundle = openDatabase(path.join(tmpDir, 'jenin.db'));
  const imageStorage = new LocalDiskImageStorage(uploadsDir);
  const app = createApp({
    ...bundle,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage,
    pushProvider: extra?.pushProvider,
    config: {
      dataDir: tmpDir,
      trustProxy: true,
      vapidPublicKey: extra?.vapidPublicKey,
      maintenanceToken: extra?.maintenanceToken,
      returnWindowHours: extra?.returnWindowHours,
      merchantReturnWindowHours: extra?.merchantReturnWindowHours,
    },
  });
  cleanups.push(() => {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
  return { app, bundle, tmpDir, uploadsDir, imageStorage };
}

describe('DV-54 Independent Review Remediations (H1, M1–M6, L3–L11)', () => {
  it('blocks SSRF push endpoints, verifies ownership on push-config, and keeps 429 subscriptions', async () => {
    const vapid = generateVapidKeys();
    const mockPush: PushDeliveryProvider = {
      async send() {
        return { ok: false, status: 429 };
      },
    };
    const { app, bundle, imageStorage } = setup({ pushProvider: mockPush, vapidPublicKey: vapid.publicKey });
    const buyerA = await verifyTestUser(app, '+970599222001', 'أمل');
    const buyerB = await verifyTestUser(app, '+970599222002', 'نور');

    const ua = crypto.createECDH('prime256v1');
    ua.generateKeys();
    const p256dh = ua.getPublicKey(null, 'uncompressed').toString('base64url');
    const auth = crypto.randomBytes(16).toString('base64url');

    for (const badUrl of [
      'https://attacker.example/x',
      'https://localhost/x',
      'https://127.0.0.1/x',
      'https://fcm.googleapis.com:8443/fcm/send/a',
    ]) {
      const r = await app.request('/api/notifications/push-subscriptions', {
        method: 'POST',
        headers: { Cookie: buyerA.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: badUrl, keys: { p256dh, auth } }),
      });
      expect(r.status, badUrl).toBe(400);
    }

    const endpoint = 'https://fcm.googleapis.com/fcm/send/shared-device';
    expect(
      (await app.request('/api/notifications/push-subscriptions', {
        method: 'POST',
        headers: { Cookie: buyerA.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint, keys: { p256dh, auth } }),
      })).status,
    ).toBe(201);

    const cfgA = (await (
      await app.request(`/api/notifications/push-config?endpoint=${encodeURIComponent(endpoint)}`, {
        headers: { Cookie: buyerA.cookie },
      })
    ).json()) as { isCurrentDeviceSubscribed: boolean };
    const cfgB = (await (
      await app.request(`/api/notifications/push-config?endpoint=${encodeURIComponent(endpoint)}`, {
        headers: { Cookie: buyerB.cookie },
      })
    ).json()) as { isCurrentDeviceSubscribed: boolean };
    expect(cfgA.isCurrentDeviceSubscribed).toBe(true);
    expect(cfgB.isCurrentDeviceSubscribed).toBe(false);

    enqueueNotificationEvent(bundle.sqlite, {
      recipientUserId: buyerA.userId,
      category: 'messages',
      eventType: 'message_received',
      entityType: 'thread',
      entityId: 't1',
      titleAr: 'رسالة',
      bodyAr: 'محتوى',
    });
    const throttled = createThrottledMaintenance({ db: bundle.db, sqlite: bundle.sqlite, imageStorage, pushProvider: mockPush }, 60_000);
    throttled.maybeRun(new Date('2026-12-23T10:00:00.000Z'));
    await new Promise((r) => setTimeout(r, 80));
    // 429 must NOT prune the subscription.
    expect(bundle.sqlite.prepare('SELECT COUNT(*) FROM push_subscriptions').pluck().get()).toBe(1);
  });

  it('rejects mismatched VAPID keys at startup and rate-limits bad maintenance Bearer tokens', async () => {
    const a = generateVapidKeys();
    const b = generateVapidKeys();
    expect(() =>
      serverSettings({
        VAPID_PUBLIC_KEY: a.publicKey,
        VAPID_PRIVATE_KEY: b.privateKey,
        VAPID_SUBJECT: 'mailto:ops@example.com',
      }),
    ).toThrow(/key pair/i);

    const { app } = setup({ maintenanceToken: 'valid-maint-token-12345' });
    for (let i = 0; i < 10; i += 1) {
      const r = await app.request('/api/admin/maintenance/run', {
        method: 'POST',
        headers: { Authorization: 'Bearer wrong-token-12345', 'X-Forwarded-For': '198.51.100.7' },
      });
      expect(r.status).toBe(401);
    }
    const blocked = await app.request('/api/admin/maintenance/run', {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong-token-12345', 'X-Forwarded-For': '198.51.100.7' },
    });
    expect(blocked.status).toBe(429);
  });

  it('sweeps old unreferenced disk files, keeps sqlite backup separate from lastBackupAt, and expires rate limits', async () => {
    const { app, bundle, tmpDir, uploadsDir, imageStorage } = setup();
    const admin = await verifyTestUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const seller = await verifyTestUser(app, '+970599222010', 'بائعة');

    // Rate-limit window expiry and purge
    expect(recordRateLimitHit(bundle.sqlite, 'b:test', 1000, 5000, 1)).toBe(true);
    expect(recordRateLimitHit(bundle.sqlite, 'b:test', 2000, 5000, 1)).toBe(false);
    expect(recordRateLimitHit(bundle.sqlite, 'b:test', 7000, 5000, 1)).toBe(true);
    expect(purgeExpiredRateLimits(bundle.sqlite, 12_500, 5000)).toBe(1);

    // ?format=sqlite must not mark full lastBackupAt
    expect(
      (await app.request('/api/admin/backup?format=sqlite', { headers: { Cookie: admin.cookie } })).status,
    ).toBe(200);
    const status = (await (
      await app.request('/api/admin/system-status', { headers: { Cookie: admin.cookie } })
    ).json()) as { lastBackupAt: string | null };
    expect(status.lastBackupAt).toBeNull();

    // Unreferenced file older than 24h is swept while live backup still succeeds
    const stray = path.join(uploadsDir, 'stray-deleted.webp');
    fs.writeFileSync(stray, await sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 1, g: 2, b: 3 } } }).webp().toBuffer());
    const oldTime = new Date(Date.now() - 26 * 60 * 60 * 1000);
    fs.utimesSync(stray, oldTime, oldTime);
    const listing = await createApprovedTestListing(app, admin.cookie, seller.cookie, { titleAr: 'قميص باقي' });
    expect(listing.listingId).toBeTruthy();

    await createBackup(bundle.sqlite, uploadsDir, path.join(tmpDir, 'snap'));
    expect(fs.existsSync(path.join(tmpDir, 'snap', 'manifest.json'))).toBe(true);

    const swept = await purgeOrphanPhotos(bundle.sqlite, imageStorage, new Date(), 24, uploadsDir);
    expect(swept.purgedCount).toBe(1);
    expect(fs.existsSync(stray)).toBe(false);
  });

  it('supports independent RETURN_WINDOW_HOURS and MERCHANT_RETURN_WINDOW_HOURS', async () => {
    const { app, bundle } = setup({ returnWindowHours: 12, merchantReturnWindowHours: 72 });
    const admin = await verifyTestUser(app, '+970599000001', 'مشرف');
    bundle.db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId)).run();
    const status = (await (
      await app.request('/api/admin/system-status', { headers: { Cookie: admin.cookie } })
    ).json()) as { operationalConfig: { returnWindowHours: number; merchantReturnWindowHours: number } };
    expect(status.operationalConfig.returnWindowHours).toBe(12);
    expect(status.operationalConfig.merchantReturnWindowHours).toBe(72);
  });

  it('preserves expired-invite anti-enumeration, accepts 59x/051 local inputs, and matches 052 across +970/+972', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-phone-remed-'));
    const uploadsDir = path.join(tmpDir, 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });
    const bundle = openDatabase(path.join(tmpDir, 'jenin.db'));
    cleanups.push(() => {
      bundle.sqlite.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const issuedAt = new Date('2026-12-01T10:00:00.000Z');
    const now = new Date('2026-12-23T10:00:00.000Z');
    const adminPhone = '+970599000001';
    ensureBootstrapAdmin(bundle.sqlite, adminPhone, issuedAt.toISOString());
    const expiredInvite = issueInvite(bundle.sqlite, 'stale-link', issuedAt);
    const activeInvite = issueInvite(bundle.sqlite, '052-user', now);

    const app = createApp({
      ...bundle,
      otpProvider: new StaffChallengePhoneAdapter(),
      imageStorage: new LocalDiskImageStorage(uploadsDir),
      now: () => now,
      config: {
        dataDir: tmpDir,
        inviteOnly: true,
        staffWhatsapp: '970599000001',
        pilotPayments: 'cash_only',
        adminPhone,
        adminBootstrapToken: 'test-bootstrap-token-1234',
      },
    });

    // Returning admin with a stale expired X-Invitation header still receives 410 (no enumeration).
    const adminExpiredReq = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Invitation': expiredInvite.token },
      body: JSON.stringify({ phone: adminPhone }),
    });
    expect(adminExpiredReq.status).toBe(410);

    // After client clears the stale invite token on 410, retry without X-Invitation succeeds.
    const adminRetryReq = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: adminPhone }),
    });
    expect(adminRetryReq.status).toBe(200);

    // 9-digit local mobile without leading 0 and local 051 prefix are accepted.
    for (const phone of ['599123456', '0511234567']) {
      const r = await app.request('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Invitation': activeInvite.token },
        body: JSON.stringify({ phone }),
      });
      expect(r.status, phone).toBe(200);
    }

    // 052 user signing in with +970 prefix matches WhatsApp confirmation with +972 prefix.
    const memberReq = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Invitation': activeInvite.token },
      body: JSON.stringify({ phone: '+970521234567' }),
    });
    expect(memberReq.status).toBe(200);
    const { reference } = (await memberReq.json()) as { reference: string };
    expect(confirmSender(bundle.sqlite, reference, '+972521234567', now)).toBe(true);
  });
});
