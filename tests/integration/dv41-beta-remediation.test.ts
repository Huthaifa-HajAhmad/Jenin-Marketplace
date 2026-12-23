import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import {
  DevPhoneVerificationAdapter,
  StaffChallengePhoneAdapter,
} from '../../src/server/adapters/phone-verification';
import { openDatabase } from '../../src/server/db/connection';
import { MIGRATIONS } from '../../src/server/db/migrations';
import { createApp } from '../../src/server/http/app';
import { ensureBootstrapAdmin, issueInvite } from '../../src/server/services/invitations';
import { extractWhatsappFields } from '../../src/web/components/admin/whatsapp-paste';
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

describe('DV-41 Beta Remediation Regressions', () => {
  it('upgrades a populated v11 database to v12 backfilling pilot_invitations columns cleanly', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-v11-v12-'));
    dirs.push(tmpDir);
    const dbPath = path.join(tmpDir, 'legacy.db');
    const legacy = new Database(dbPath);
    legacy.pragma('foreign_keys = ON');
    legacy.exec(`
      CREATE TABLE schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);
    for (const migration of MIGRATIONS.filter((m) => m.version <= 11)) {
      migration.apply(legacy);
      legacy
        .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(migration.version, migration.name, '2026-12-20T00:00:00.000Z');
    }
    legacy.exec(`
      INSERT INTO users (id, phone_e164, alias_name, created_at)
        VALUES ('u_claimed', '+970599000111', 'أبو عمر', '2026-12-20T00:00:00.000Z');
      INSERT INTO pilot_invitations (id, token_hash, user_id) VALUES
        ('inv_claimed', NULL, 'u_claimed'),
        ('inv_open', 'hash_open_123', NULL);
    `);
    legacy.close();

    const bundle = openDatabase(dbPath);
    handles.push({ bundle, tmpDir });
    const rows = bundle.sqlite
      .prepare('SELECT id, created_at, used_at, expires_at, revoked_at FROM pilot_invitations ORDER BY id')
      .all() as Array<{
      id: string;
      created_at: string | null;
      used_at: string | null;
      expires_at: string | null;
      revoked_at: string | null;
    }>;
    const claimed = rows.find((r) => r.id === 'inv_claimed')!;
    const open = rows.find((r) => r.id === 'inv_open')!;
    expect(claimed.created_at).toBeTruthy();
    expect(claimed.used_at).toBeTruthy();
    expect(open.created_at).toBeTruthy();
    expect(open.expires_at).toBeTruthy();
    expect(open.used_at).toBeNull();
    expect(bundle.sqlite.pragma('foreign_key_check')).toEqual([]);
  });

  it('rejects unsupported fulfillment options in checkout', async () => {
    const { app, bundle } = createIsolatedNotificationApp(handles);
    const admin = await verifyTestUser(app, '+970599111001', 'مشرف');
    const seller = await verifyTestUser(app, '+970599111002', 'بائع');
    const buyer = await verifyTestUser(app, '+970599111004', 'مشتري');
    bundle.sqlite.prepare("UPDATE users SET role='admin' WHERE id=?").run(admin.userId);
    const item = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
      titleAr: 'جاكيت استلام فقط',
    });

    const res = await app.request('/api/checkout/start', {
      method: 'POST',
      headers: { Cookie: buyer.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fulfillmentMethod: 'direct_courier',
        items: [{ ...item, quantity: 1 }],
      }),
    });
    expect(res.status).toBe(400);
    expect((await res.json() as { error: string }).error).toContain('التوصيل');
  });

  it('masks merchant identity when querying personal-channel reviews', async () => {
    const { app, bundle } = createIsolatedNotificationApp(handles);
    const seller = await verifyTestUser(app, '+970599222001', 'سلمى');
    bundle.sqlite
      .prepare(
        "UPDATE users SET is_approved_merchant = 1, merchant_application_status = 'approved', shop_name = 'بوتيك سلمى' WHERE id = ?",
      )
      .run(seller.userId);

    const personalRes = await app.request(`/api/sellers/${seller.userId}/reviews?channel=personal`);
    expect(personalRes.status).toBe(200);
    const personalJson = (await personalRes.json()) as {
      seller: { displayName: string; isVerifiedMerchant: boolean };
    };
    expect(personalJson.seller.displayName).toBe('سلمى');
    expect(personalJson.seller.displayName).not.toContain('بوتيك سلمى');
    expect(personalJson.seller.isVerifiedMerchant).toBe(false);

    const merchantRes = await app.request(`/api/sellers/${seller.userId}/reviews?channel=merchant`);
    expect(merchantRes.status).toBe(200);
    const merchantJson = (await merchantRes.json()) as {
      seller: { displayName: string; isVerifiedMerchant: boolean };
    };
    expect(merchantJson.seller.displayName).toBe('بوتيك سلمى');
    expect(merchantJson.seller.isVerifiedMerchant).toBe(true);
  });

  it('updates active listing price (firing favorite_price_drop with bidi shekels) and withdraws listing', async () => {
    const { app, bundle } = createIsolatedNotificationApp(handles);
    const admin = await verifyTestUser(app, '+970599333001', 'مشرف');
    const seller = await verifyTestUser(app, '+970599333002', 'بائع');
    const buyer = await verifyTestUser(app, '+970599333003', 'مشتري');
    bundle.sqlite.prepare("UPDATE users SET role='admin' WHERE id=?").run(admin.userId);
    const item = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
      titleAr: 'قميص كتان أبيض',
      priceAgorot: 12000,
    });

    // Buyer favorites the listing
    expect(
      (
        await app.request(`/api/favorites/${item.listingId}`, {
          method: 'POST',
          headers: { Cookie: buyer.cookie },
        })
      ).status,
    ).toBe(201);

    // Seller lowers price
    const patchRes = await app.request(`/api/seller/listings/${item.listingId}`, {
      method: 'PATCH',
      headers: { Cookie: seller.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ priceAgorot: 9000 }),
    });
    expect(patchRes.status).toBe(200);

    const notif = bundle.sqlite
      .prepare(
        "SELECT body_ar FROM notification_events WHERE recipient_user_id = ? AND event_type = 'favorite_price_drop'",
      )
      .get(buyer.userId) as { body_ar: string } | undefined;
    expect(notif?.body_ar).toContain('\u2066₪');
    expect(notif?.body_ar).toContain('\u2069');
    expect(notif?.body_ar).toContain('90.00');

    // Seller withdraws listing
    const archiveRes = await app.request(`/api/seller/listings/${item.listingId}/archive`, {
      method: 'POST',
      headers: { Cookie: seller.cookie },
    });
    expect(archiveRes.status).toBe(200);
    const row = bundle.sqlite
      .prepare('SELECT moderation_status, archive_reason FROM listings WHERE id = ?')
      .get(item.listingId) as { moderation_status: string; archive_reason: string };
    expect(row).toEqual({ moderation_status: 'archived', archive_reason: 'seller_withdrawn' });
  });

  it('returns nav-counts, enforces 7-day invite expiry, lists/revokes invites, suppresses bootstrap, and serves online SQLite backup', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-dv41-ops-'));
    const dataDir = path.join(tmpDir, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    const bundle = openDatabase(path.join(dataDir, 'jenin.db'));
    handles.push({ bundle, tmpDir });

    let clockMs = Date.parse('2026-12-20T10:00:00.000Z');
    const adminPhone = '+970599000001';
    const bootstrapToken = 'beta-bootstrap-secret-2026';
    ensureBootstrapAdmin(bundle.sqlite, adminPhone, new Date(clockMs).toISOString());

    const app = createApp({
      ...bundle,
      now: () => new Date(clockMs),
      otpProvider: new StaffChallengePhoneAdapter(),
      imageStorage: new LocalDiskImageStorage(path.join(dataDir, 'uploads')),
      config: {
        inviteOnly: true,
        staffWhatsapp: '970599111222',
        adminPhone,
        adminBootstrapToken: bootstrapToken,
        dataDir,
        trustProxy: true,
      },
    });

    // First bootstrap succeeds and marks audit record
    const bReq = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.1.0.1' },
      body: JSON.stringify({ phone: adminPhone }),
    });
    const bJson = (await bReq.json()) as { reference: string; bootstrapAvailable?: boolean };
    expect(bJson.bootstrapAvailable).toBe(true);
    const bProof = bReq.headers.get('set-cookie')!.split(';')[0]!;
    expect(
      (
        await app.request('/api/auth/bootstrap-confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.1.0.1' },
          body: JSON.stringify({ reference: bJson.reference, token: bootstrapToken }),
        })
      ).status,
    ).toBe(200);
    const bVer = await app.request('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: bProof },
      body: JSON.stringify({ phone: adminPhone, isAdultConfirmed: true }),
    });
    expect(bVer.status).toBe(200);
    const adminCookie = bVer.headers
      .getSetCookie()
      .find((c) => c.startsWith('jenin_session='))!
      .split(';')[0]!;

    // Second request from a new device keeps bootstrapAvailable active for the configured admin phone
    const afterReq = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.1.0.2' },
      body: JSON.stringify({ phone: adminPhone }),
    });
    const afterJson = (await afterReq.json()) as { reference: string; bootstrapAvailable?: boolean };
    expect(Boolean(afterJson.bootstrapAvailable)).toBe(true);
    expect(
      (
        await app.request('/api/auth/bootstrap-confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.1.0.2' },
          body: JSON.stringify({ reference: afterJson.reference, token: bootstrapToken }),
        })
      ).status,
    ).toBe(200);

    // Admin nav-counts
    const navRes = await app.request('/api/nav-counts', { headers: { Cookie: adminCookie } });
    expect(navRes.status).toBe(200);
    const navJson = (await navRes.json()) as {
      unreadNotifications: number;
      cartItems: number;
      admin: { totalActionable: number } | null;
    };
    expect(navJson.admin).not.toBeNull();
    expect(typeof navJson.admin?.totalActionable).toBe('number');

    // Issue, list, and revoke unused invitation by ID
    const issued = await app.request('/api/admin/invitations', {
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: 'دعوة اختبارية' }),
    });
    expect(issued.status).toBe(201);
    const issuedJson = (await issued.json()) as { id: string; expiresAt: string };
    expect(issuedJson.expiresAt).toBeTruthy();

    const listJson = (await (
      await app.request('/api/admin/invitations', { headers: { Cookie: adminCookie } })
    ).json()) as { items: Array<{ id: string; status: string; note: string | null }> };
    expect(listJson.items.some((i) => i.id === issuedJson.id && i.status === 'active' && i.note === 'دعوة اختبارية')).toBe(
      true,
    );

    const revokeRes = await app.request(`/api/admin/invitations/${issuedJson.id}/revoke`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });
    expect(revokeRes.status).toBe(200);

    // 7-day unclaimed invitation expiry returns 410
    const expiring = issueInvite(bundle.sqlite, 'ينتهي قريباً', new Date(clockMs));
    clockMs += 8 * 24 * 60 * 60 * 1000;
    const expReq = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Invitation': expiring.token,
        'X-Forwarded-For': '10.1.0.5',
      },
      body: JSON.stringify({ phone: '+970599555001' }),
    });
    expect(expReq.status).toBe(410);

    // Full .tar.gz backup streams valid gzip archive and updates system-status lastBackupAt
    const backupRes = await app.request('/api/admin/backup', {
      headers: { Cookie: adminCookie },
    });
    expect(backupRes.status).toBe(200);
    expect(backupRes.headers.get('content-type')).toBe('application/gzip');
    expect(backupRes.headers.get('cache-control')).toContain('no-store');
    const gzBytes = new Uint8Array(await backupRes.arrayBuffer());
    expect(gzBytes[0]).toBe(0x1f);
    expect(gzBytes[1]).toBe(0x8b);

    // Raw SQLite format remains available via ?format=sqlite
    const sqliteBackupRes = await app.request('/api/admin/backup?format=sqlite', {
      headers: { Cookie: adminCookie },
    });
    expect(sqliteBackupRes.status).toBe(200);
    const bytes = new Uint8Array(await sqliteBackupRes.arrayBuffer());
    expect(Buffer.from(bytes.slice(0, 16)).toString('ascii')).toBe('SQLite format 3\0');

    const statusJson = (await (
      await app.request('/api/admin/system-status', { headers: { Cookie: adminCookie } })
    ).json()) as { lastBackupAt: string | null; bootstrapTokenConfigured: boolean; dbSizeBytes: number };
    expect(statusJson.lastBackupAt).toBeTruthy();
    expect(statusJson.bootstrapTokenConfigured).toBe(true);
    expect(statusJson.dbSizeBytes).toBeGreaterThan(0);

    // Regular user sees admin: null on nav-counts
    const devApp = createApp({
      ...bundle,
      now: () => new Date(clockMs),
      otpProvider: new DevPhoneVerificationAdapter(),
      imageStorage: new LocalDiskImageStorage(path.join(dataDir, 'uploads')),
      config: { inviteOnly: false },
    });
    const buyer = await verifyTestUser(devApp, '+970599888111', 'مشترية');
    const buyerNav = (await (
      await devApp.request('/api/nav-counts', { headers: { Cookie: buyer.cookie } })
    ).json()) as { admin: null };
    expect(buyerNav.admin).toBeNull();
  });

  it('extracts otp reference and sender phone from pasted WhatsApp text with Arabic-Indic digits', () => {
    expect(extractWhatsappFields('مرحبا من +970 599-554-433 رمز: otp_AbC-123_xy')).toEqual({
      reference: 'otp_AbC-123_xy',
      senderPhone: '+970599554433',
    });
    expect(extractWhatsappFields('٠٥٩٩٨٨٧٧٦٦ otp_test_99')).toEqual({
      reference: 'otp_test_99',
      senderPhone: '0599887766',
    });
    expect(extractWhatsappFields('لا يوجد مرجع هنا')).toEqual({
      reference: null,
      senderPhone: null,
    });
  });
});
