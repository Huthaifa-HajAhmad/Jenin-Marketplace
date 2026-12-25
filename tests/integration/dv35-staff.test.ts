import { expect, it, onTestFinished } from 'vitest';
import { serverSettings } from '../../src/server/settings';
import { openDatabase } from '../../src/server/db/connection';
import { createApp } from '../../src/server/http/app';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { issueInvite } from '../../src/server/services/invitations';

function fixture(phone: string) {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const now = new Date();
  const app = createApp({ ...db, now: () => now,
    otpProvider: new DevPhoneVerificationAdapter(), imageStorage: new LocalDiskImageStorage('data/uploads'),
    config: { inviteOnly: true, staffWhatsapp: '970599111222' } });
  const { token } = issueInvite(db.sqlite);
  const headers = { 'Content-Type': 'application/json', 'X-Invitation': token };
  const request = () => app.request('/api/auth/request-otp', {
    method: 'POST', headers, body: JSON.stringify({ phone }),
  });
  const verify = (cookie = '') => app.request('/api/auth/verify-otp', {
    method: 'POST', headers: { ...headers, cookie }, body: JSON.stringify({ phone, isAdultConfirmed: true }),
  });
  return { request, verify, now, sqlite: db.sqlite };
}

it.each(['+970599888777', '+972569888777'])('requires the sender and original browser for %s', async phone => {
  const { request, verify, now, sqlite } = fixture(phone);
  const response = await request();
  const data = await response.json();
  expect(data.devCode).toBeUndefined();
  expect(data.reference).toBeTruthy();
  const cookie = response.headers.get('set-cookie')!.split(';')[0]!;
  expect((await verify(cookie)).ok).toBe(false);
  const { confirmSender } = await import('../../src/server/services/staff-confirmation');
  expect(confirmSender(sqlite, data.reference, '', now)).toBe(false);
  expect(confirmSender(sqlite, data.reference, '0599000000', now)).toBe(false);
  expect(confirmSender(sqlite, data.reference, phone, now)).toBe(true);
  expect(confirmSender(sqlite, data.reference, phone, now)).toBe(false);
  expect((await verify()).ok).toBe(false);
  expect((await verify(cookie)).status).toBe(200);
  expect((await verify(cookie)).ok).toBe(false);
});

it('rejects replaced and expired references', async () => {
  const phone = '0599888777';
  const { request, now, sqlite } = fixture(phone);
  const first = await (await request()).json();
  const last = await (await request()).json();
  const { confirmSender } = await import('../../src/server/services/staff-confirmation');
  expect(confirmSender(sqlite, first.reference, phone, now)).toBe(false);
  now.setMinutes(now.getMinutes() + 31);
  expect(confirmSender(sqlite, last.reference, phone, now)).toBe(false);
});

it('restricts staff confirmation to private invitations with no visible development code', () => {
  const staff = { STAFF_WHATSAPP: '970599111222', INVITE_ONLY: 'true' };
  expect(serverSettings(staff).staffWhatsapp).toBe(staff.STAFF_WHATSAPP);
  expect(() => serverSettings({ ...staff, INVITE_ONLY: 'false' })).toThrow(/INVITE_ONLY/);
  expect(() => serverSettings({ ...staff, DEV_OTP_VISIBLE: 'true' })).toThrow(/visible/);
  expect(() => serverSettings({ ...staff, NODE_ENV: 'production' })).toThrow(/PILOT_PAYMENTS/);
});

it('allows NODE_ENV=production and HOST=0.0.0.0 with STAFF_WHATSAPP pilot config without creating DATA_DIR', async () => {
  const { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const path = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const root = mkdtempSync(path.join(tmpdir(), 'jenin-pilot-prod-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const data = path.join(root, 'unused-data');
  for (const file of ['dist/server/index.mjs', 'dist/web/index.html', 'dist/web/sw.js']) {
    mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(root, file), '');
  }
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    HOST: '0.0.0.0',
    PORT: '3001',
    DATA_DIR: data,
    INVITE_ONLY: 'true',
    STAFF_WHATSAPP: '970599111222',
    PILOT_PAYMENTS: 'cash_only',
    ADMIN_PHONE: '+970599000001',
    ADMIN_BOOTSTRAP_TOKEN: 'pilot-bootstrap-secret-1234',
    TRUSTED_ORIGINS: 'https://jenin.up.railway.app',
    TRUST_PROXY: 'true',
    ALLOW_DEV_SEED: undefined,
    DEV_OTP_VISIBLE: undefined,
  };
  const loader = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
  const result = spawnSync(
    process.execPath,
    ['--import', loader, path.resolve('src/server/index.ts'), '--check-production'],
    { cwd: root, encoding: 'utf8', timeout: 20000, env },
  );
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('Production configuration OK.');
  expect(existsSync(data)).toBe(false);
}, 25000);

it('bootstraps the first admin device and serves /admin phone-confirmation and invitation routes', async () => {
  const { ensureBootstrapAdmin } = await import('../../src/server/services/invitations');
  const { StaffChallengePhoneAdapter } = await import('../../src/server/adapters/phone-verification');
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const now = new Date('2026-12-21T10:00:00Z');
  const adminPhone = '+970599000001';
  const bootstrapToken = 'super-secret-bootstrap-token-99';
  ensureBootstrapAdmin(db.sqlite, adminPhone, now.toISOString());

  const app = createApp({
    ...db,
    now: () => now,
    otpProvider: new StaffChallengePhoneAdapter(),
    imageStorage: new LocalDiskImageStorage('data/uploads'),
    config: {
      inviteOnly: true,
      staffWhatsapp: '970599111222',
      staffReceipts: true,
      pilotPayments: 'cash_only',
      adminPhone,
      adminBootstrapToken: bootstrapToken,
      trustProxy: true,
    },
  });

  // Request OTP for admin phone (bootstrapAvailable flag is server-wide).
  const reqRes = await app.request('/api/auth/request-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.9.0.1' },
    body: JSON.stringify({ phone: adminPhone }),
  });
  expect(reqRes.status).toBe(200);
  const reqData = await reqRes.json() as { reference: string; bootstrapAvailable?: boolean };
  expect(reqData.bootstrapAvailable).toBe(true);
  const proofCookie = reqRes.headers.get('set-cookie')!.split(';')[0]!;

  // Non-admin phone cannot be confirmed by bootstrap token.
  const otherReq = await app.request('/api/auth/request-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.9.0.2' },
    body: JSON.stringify({ phone: '+970599444333' }),
  });
  const otherRef = ((await otherReq.json()) as { reference: string }).reference;
  expect((await app.request('/api/auth/bootstrap-confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.9.0.2' },
    body: JSON.stringify({ reference: otherRef, token: bootstrapToken }),
  })).status).toBe(403);

  // Wrong bootstrap token fails with 403 and rate-limits after 5 attempts from same client.
  for (let i = 0; i < 5; i += 1) {
    const bad = await app.request('/api/auth/bootstrap-confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.9.1.1' },
      body: JSON.stringify({ reference: reqData.reference, token: 'wrong-token-value' }),
    });
    expect(bad.status).toBe(403);
  }
  expect((await app.request('/api/auth/bootstrap-confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.9.1.1' },
    body: JSON.stringify({ reference: reqData.reference, token: bootstrapToken }),
  })).status).toBe(429);

  // Valid token from another client confirms admin challenge and signs in.
  expect((await app.request('/api/auth/bootstrap-confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.9.0.1' },
    body: JSON.stringify({ reference: reqData.reference, token: bootstrapToken }),
  })).status).toBe(200);
  const verifyRes = await app.request('/api/auth/verify-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: proofCookie },
    body: JSON.stringify({ phone: adminPhone, isAdultConfirmed: true }),
  });
  expect(verifyRes.status).toBe(200);
  const adminCookie = verifyRes.headers.getSetCookie().find(c => c.startsWith('jenin_session='))!.split(';')[0]!;
  const adminHeaders = { 'Content-Type': 'application/json', cookie: adminCookie };

  // Issue an invite, sign in a participant through /admin phone-confirmations, look up, revoke, and delete.
  const issueRes = await app.request('/api/admin/invitations', { method: 'POST', headers: adminHeaders });
  expect(issueRes.status).toBe(201);
  const { id: inviteId, inviteUrl } = await issueRes.json() as { id: string; inviteUrl: string };
  const token = new URL(inviteUrl).hash.slice('#invite='.length);

  // Admin cannot revoke their own invitation.
  const adminLookup = await (await app.request(
    `/api/admin/invitations/lookup?phone=${encodeURIComponent(adminPhone)}`,
    { headers: adminHeaders },
  )).json() as { item: { invitationId: string } };
  expect((await app.request(`/api/admin/invitations/${adminLookup.item.invitationId}`, {
    method: 'DELETE',
    headers: adminHeaders,
  })).status).toBe(409);

  const userPhone = '+970599777666';
  const uReq = await app.request('/api/auth/request-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Invitation': token, 'X-Forwarded-For': '10.9.2.1' },
    body: JSON.stringify({ phone: userPhone }),
  });
  const uData = await uReq.json() as { reference: string };
  const uProof = uReq.headers.get('set-cookie')!.split(';')[0]!;
  expect((await app.request('/api/admin/phone-confirmations', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ reference: uData.reference, senderPhone: userPhone, note: 'incoming call' }),
  })).status).toBe(200);

  const listRes = await (await app.request('/api/admin/phone-confirmations', { headers: adminHeaders })).json() as {
    items: Array<{ phoneMasked: string; evidenceNote: string }>;
  };
  expect(listRes.items[0]?.phoneMasked).toContain('***');
  expect(listRes.items[0]?.phoneMasked).not.toBe(userPhone);
  expect(listRes.items[0]?.evidenceNote).toBe('incoming call');

  const uVerify = await app.request('/api/auth/verify-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Invitation': token, cookie: uProof },
    body: JSON.stringify({ phone: userPhone, isAdultConfirmed: true }),
  });
  expect(uVerify.status).toBe(200);
  const uCookie = uVerify.headers.getSetCookie().find(c => c.startsWith('jenin_session='))!.split(';')[0]!;

  // cash_only mode blocks bank_transfer payout preference.
  expect((await app.request('/api/seller/payout-method', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: uCookie },
    body: JSON.stringify({ payoutMethod: 'bank_transfer' }),
  })).status).toBe(409);

  // Cannot delete before revoking.
  expect((await app.request('/api/admin/invitations/delete-revoked-user', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ phone: userPhone, confirm: true }),
  })).status).toBe(409);

  expect((await app.request(`/api/admin/invitations/${inviteId}`, {
    method: 'DELETE',
    headers: adminHeaders,
  })).status).toBe(200);
  expect((await app.request('/api/admin/invitations/delete-revoked-user', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ phone: userPhone, confirm: true }),
  })).status).toBe(200);
});

it('blocks bank receipts on handover, refund, and payment-review in cash_only mode while accepting cash', async () => {
  const { createIsolatedNotificationApp, verifyTestUser, createApprovedTestListing } = await import('./dv05b-test-helpers');
  const handles: Array<import('./dv05b-test-helpers').IsolatedHandle> = [];
  onTestFinished(async () => {
    const fs = await import('node:fs');
    for (const h of handles) {
      h.bundle.sqlite.close();
      fs.rmSync(h.tmpDir, { recursive: true, force: true });
    }
  });
  const { app, bundle } = createIsolatedNotificationApp(handles, undefined, true);
  // Create a cash_only app using the same DB.
  const cashOnlyApp = createApp({
    ...bundle,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('data/uploads'),
    config: { staffReceipts: true, pilotPayments: 'cash_only' },
  });
  const admin = await verifyTestUser(app, '+970599111001', 'مشرف');
  const seller = await verifyTestUser(app, '+970599111002', 'بائع');
  const buyer = await verifyTestUser(app, '+970599111004', 'مشتري');
  bundle.sqlite.prepare("UPDATE users SET role='admin' WHERE id=?").run(admin.userId);
  const post = (route: string, body = {}, Cookie = admin.cookie) => cashOnlyApp.request('/api/' + route, {
    method: 'POST', headers: { Cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const item = await createApprovedTestListing(app, admin.cookie, seller.cookie, { titleAr: 'بنطال نقدي' });
  const checkout = await post('checkout/start', {
    fulfillmentMethod: 'shop_pickup', items: [{ ...item, quantity: 1 }],
  }, buyer.cookie);
  const { checkoutSessionId } = await checkout.json() as { checkoutSessionId: string };
  const placed = await post('checkout/' + checkoutSessionId + '/submit', {}, buyer.cookie);
  const id = (await placed.json() as { orders: { id: string }[] }).orders[0]!.id;
  expect((await post('seller/orders/' + id + '/confirm', {}, seller.cookie)).status).toBe(200);
  expect((await post('admin/orders/' + id + '/arrive-hub')).status).toBe(200);

  expect((await post('admin/orders/' + id + '/handover', {
    custodian: 'shop', actualCollectedAgorot: 12000, receiptRef: 'bank:NOPE-1',
  })).status).toBe(409);
  expect((await post('admin/orders/' + id + '/handover', {
    custodian: 'shop', actualCollectedAgorot: 12000, receiptRef: 'cash:OK-1',
  })).status).toBe(200);
  expect((await post('admin/orders/' + id + '/partial-refund', {
    reason: 'تجربة', principalAgorot: 1000, actualRefundedAgorot: 1000, receiptRef: 'bank:NOPE-2',
  })).status).toBe(409);
  expect((await post('admin/orders/' + id + '/partial-refund', {
    reason: 'تجربة', principalAgorot: 1000, actualRefundedAgorot: 1000, receiptRef: 'cash:OK-2',
  })).status).toBe(200);

  const crypto = await import('node:crypto');
  const req = { custodian: 'shop', actualCollectedAgorot: 12000, receiptRef: 'cash:STUCK-CO', deliveryFeeAgorot: 0 };
  const reqHash = crypto.createHash('sha256').update(JSON.stringify(req)).digest('hex');
  bundle.sqlite.prepare(`INSERT INTO financial_operations
    (id, idempotency_key, operation_type, entity_id, status, amount_agorot, error_text, result_json, created_at)
    VALUES ('fop_co_test', 'co-key', 'order_collection', ?, 'pending', 12000, 'interrupted', ?, '2026-12-21T00:00:00.000Z')`)
    .run(id, JSON.stringify({ requestHash: reqHash, request: req }));
  expect((await post('admin/payment-review/fop_co_test', {
    outcome: 'paid', evidence: 'bank-1', reason: 'checked', receipt: 'bank:NOPE-3', amountAgorot: 12000,
  })).status).toBe(409);
});

it('prevents unauthenticated enumeration, quota burn, and hijacking in staffWhatsapp mode', async () => {
  const db = openDatabase(':memory:');
  onTestFinished(() => { db.sqlite.close(); });
  const now = new Date('2026-12-20T12:00:00Z');
  const app = createApp({
    ...db,
    now: () => now,
    otpProvider: new DevPhoneVerificationAdapter(),
    imageStorage: new LocalDiskImageStorage('data/uploads'),
    config: { inviteOnly: true, staffWhatsapp: '970599111222', trustProxy: true },
  });
  const memberPhone = '+970599333444';
  const strangerPhone = '+970599333555';
  const { token } = issueInvite(db.sqlite);
  const memberStart = await app.request('/api/auth/request-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Invitation': token, 'X-Forwarded-For': '10.0.0.1' },
    body: JSON.stringify({ phone: memberPhone }),
  });
  expect(memberStart.status).toBe(200);
  const memberData = await memberStart.json() as { reference: string };
  const memberCookie = memberStart.headers.get('set-cookie')!.split(';')[0]!;

  // Stranger with no invite gets identical 200 shape and writes zero DB rows.
  const strangerStart = await app.request('/api/auth/request-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.2' },
    body: JSON.stringify({ phone: strangerPhone }),
  });
  expect(strangerStart.status).toBe(200);
  const strangerData = await strangerStart.json() as { reference: string; staffWhatsapp: string; phoneE164: string; expiresAt: string };
  expect(Object.keys(strangerData).sort()).toEqual(Object.keys(memberData).sort());
  expect(db.sqlite.prepare('SELECT COUNT(*) FROM otp_challenges WHERE phone_e164 = ?').pluck().get(strangerPhone)).toBe(0);
  const strangerCookie = strangerStart.headers.get('set-cookie')!.split(';')[0]!;
  const strangerVerify = await app.request('/api/auth/verify-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: strangerCookie },
    body: JSON.stringify({ phone: strangerPhone, isAdultConfirmed: true }),
  });
  expect(strangerVerify.status).toBe(409);

  // Sign in the member so they become a returning member with a claimed invitation.
  const { confirmSender } = await import('../../src/server/services/staff-confirmation');
  expect(confirmSender(db.sqlite, memberData.reference, memberPhone, now, { actor: 'staff-a', note: 'WA inbox' })).toBe(true);
  const signedIn = await app.request('/api/auth/verify-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Invitation': token, cookie: memberCookie },
    body: JSON.stringify({ phone: memberPhone, isAdultConfirmed: true }),
  });
  expect(signedIn.status).toBe(200);

  // Audit record survives purgeExpiredAuth.
  const { purgeExpiredAuth } = await import('../../src/server/services/auth-service');
  purgeExpiredAuth(db.sqlite, new Date(now.getTime() + 60 * 60 * 1000));
  const auditRow = db.sqlite.prepare('SELECT staff_actor, evidence_note, phone_e164 FROM phone_confirmation_audit').get() as {
    staff_actor: string; evidence_note: string; phone_e164: string;
  } | undefined;
  expect(auditRow).toEqual({ staff_actor: 'staff-a', evidence_note: 'WA inbox', phone_e164: memberPhone });

  // Returning member starts a legitimate login from IP 10.0.0.3.
  const realLogin = await app.request('/api/auth/request-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.3' },
    body: JSON.stringify({ phone: memberPhone }),
  });
  expect(realLogin.status).toBe(200);
  const realData = await realLogin.json() as { reference: string };
  const realCookie = realLogin.headers.get('set-cookie')!.split(';')[0]!;

  // Attacker from different IP sends 6 spoofed requests for memberPhone; realLogin must stay valid!
  for (let i = 0; i < 6; i += 1) {
    await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.0.1.${i}` },
      body: JSON.stringify({ phone: memberPhone }),
    });
  }
  expect(confirmSender(db.sqlite, realData.reference, memberPhone, new Date(now.getTime() + 1000))).toBe(true);
  const realVerify = await app.request('/api/auth/verify-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https', cookie: realCookie },
    body: JSON.stringify({ phone: memberPhone, isAdultConfirmed: true }),
  });
  expect(realVerify.status).toBe(200);
  const deletedProofCookie = realVerify.headers.getSetCookie().find(c => c.startsWith('jenin_proof='));
  expect(deletedProofCookie).toContain('Secure');
});

it('isolates decoy rate limits when trustProxy is false, uses rightmost X-Forwarded-For hop, and enforces body size limits', async () => {
  const { ensureBootstrapAdmin } = await import('../../src/server/services/invitations');
  const { confirmSender } = await import('../../src/server/services/staff-confirmation');
  const { StaffChallengePhoneAdapter } = await import('../../src/server/adapters/phone-verification');
  const { MAX_UPLOAD_BYTES } = await import('../../src/server/services/image-processor');

  // (a) One client may ask about 30 numbers. After that a member and a stranger get the same answer.
  const dbLocal = openDatabase(':memory:');
  onTestFinished(() => { dbLocal.sqlite.close(); });
  const now = new Date('2026-12-21T12:00:00Z');
  const appLocal = createApp({
    ...dbLocal,
    now: () => now,
    otpProvider: new StaffChallengePhoneAdapter(),
    imageStorage: new LocalDiskImageStorage('data/uploads'),
    config: { inviteOnly: true, staffWhatsapp: '970599111222', trustProxy: false },
  });
  const memberPhone = '+970599661100';
  const { token } = issueInvite(dbLocal.sqlite);
  const start = await appLocal.request('/api/auth/request-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Invitation': token },
    body: JSON.stringify({ phone: memberPhone }),
  });
  expect(start.status).toBe(200);
  const startData = await start.json() as { reference: string };
  const startProof = start.headers.get('set-cookie')!.split(';')[0]!;
  expect(confirmSender(dbLocal.sqlite, startData.reference, memberPhone, now)).toBe(true);
  const signInRes = await appLocal.request('/api/auth/verify-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Invitation': token, cookie: startProof },
    body: JSON.stringify({ phone: memberPhone, isAdultConfirmed: true }),
  });
  expect(signInRes.status).toBe(200);
  const memberCookie = signInRes.headers.getSetCookie().find(c => c.startsWith('jenin_session='))!.split(';')[0]!;

  for (let i = 0; i < 30; i += 1) {
    const decoy = await appLocal.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: `+9705998800${String(i).padStart(2, '0')}` }),
    });
    expect(decoy.status).toBe(200);
  }
  for (let i = 30; i < 32; i += 1) {
    const blocked = await appLocal.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: `+9705998800${String(i).padStart(2, '0')}` }),
    });
    expect(blocked.status).toBe(429);
  }
  const memberRetry = await appLocal.request('/api/auth/request-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: memberPhone }),
  });
  expect(memberRetry.status).toBe(429);

  // (c) >256 KB JSON body returns 413.
  const hugeJson = JSON.stringify({ phone: memberPhone, pad: 'x'.repeat(260 * 1024) });
  expect((await appLocal.request('/api/auth/request-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: hugeJson,
  })).status).toBe(413);

  // Oversized (>8 MB, <10 MB) garment photo upload returns 413 before processing.
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(MAX_UPLOAD_BYTES + 1024)], { type: 'image/png' }), 'big.png');
  expect((await appLocal.request('/api/uploads/garment-photo', {
    method: 'POST',
    headers: { cookie: memberCookie },
    body: form,
  })).status).toBe(413);

  // (b) trustProxy: true uses rightmost X-Forwarded-For hop so rotating leftmost IPs still hits 429 on 6th bootstrap try.
  const dbProxy = openDatabase(':memory:');
  onTestFinished(() => { dbProxy.sqlite.close(); });
  const adminPhone = '+970599000099';
  ensureBootstrapAdmin(dbProxy.sqlite, adminPhone, now.toISOString());
  const appProxy = createApp({
    ...dbProxy,
    now: () => now,
    otpProvider: new StaffChallengePhoneAdapter(),
    imageStorage: new LocalDiskImageStorage('data/uploads'),
    config: {
      inviteOnly: true,
      staffWhatsapp: '970599111222',
      adminPhone,
      adminBootstrapToken: 'bootstrap-secret-rightmost-99',
      trustProxy: true,
    },
  });
  const bootStart = await appProxy.request('/api/auth/request-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.7' },
    body: JSON.stringify({ phone: adminPhone }),
  });
  const { reference } = await bootStart.json() as { reference: string };
  for (let i = 0; i < 5; i += 1) {
    const attempt = await appProxy.request('/api/auth/bootstrap-confirm', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': `198.51.100.${i}, 203.0.113.7`,
      },
      body: JSON.stringify({ reference, token: 'wrong-token' }),
    });
    expect(attempt.status).toBe(403);
  }
  const sixth = await appProxy.request('/api/auth/bootstrap-confirm', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': '198.51.100.99, 203.0.113.7',
    },
    body: JSON.stringify({ reference, token: 'wrong-token' }),
  });
  expect(sixth.status).toBe(429);
});
