import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { inspectChatMessage } from '../../src/domain/messaging/contact-filter';
import { computeProportionalRefundPlan } from '../../src/domain/settlement/ledger';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { StaffChallengePhoneAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase, type DatabaseBundle } from '../../src/server/db/connection';
import { createApp } from '../../src/server/http/app';
import { deleteAccount } from '../../src/server/services/account-deletion';
import { ensureBootstrapAdmin, isBootstrapCompleted, issueInvite } from '../../src/server/services/invitations';
import { confirmSender } from '../../src/server/services/staff-confirmation';
import { openDisputeCase } from '../../src/server/services/dispute-intake';
import { adjudicateDisputeCase } from '../../src/server/services/dispute-decisions';
import { runWeeklySettlement } from '../../src/server/services/settlement-service';
import { palestinePhoneVariants, isSamePalestinePhone } from '../../src/shared/arabic/normalize';
import {
  createApprovedTestListing,
  createIsolatedNotificationApp,
  verifyTestUser,
  type IsolatedHandle,
} from './dv05b-test-helpers';

const handles: Array<{ bundle: DatabaseBundle; tmpDir: string }> = [];

afterEach(() => {
  for (const { bundle, tmpDir } of handles.splice(0)) {
    bundle.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

function createPilotApp(opts?: { webhookVerify?: string; appSecret?: string }) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-dv46-'));
  const bundle = openDatabase(':memory:');
  handles.push({ bundle, tmpDir });
  const now = new Date('2026-12-22T18:00:00.000Z');
  const adminPhone = '+972598051380';
  const bootstrapToken = 'dv46-bootstrap-secret-2026';
  ensureBootstrapAdmin(bundle.sqlite, adminPhone, now.toISOString());

  const app = createApp({
    db: bundle.db,
    sqlite: bundle.sqlite,
    otpProvider: new StaffChallengePhoneAdapter(),
    imageStorage: new LocalDiskImageStorage(tmpDir),
    now: () => now,
    config: {
      inviteOnly: true,
      staffWhatsapp: '972598051380',
      pilotPayments: 'cash_only',
      adminPhone,
      adminBootstrapToken: bootstrapToken,
      whatsappWebhookVerifyToken: opts?.webhookVerify ?? 'verify-token-2026',
      whatsappAppSecret: opts?.appSecret ?? 'meta-app-secret-2026',
    },
  });
  return { app, bundle, now, adminPhone, bootstrapToken };
}

function signPayload(secret: string, body: string): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex')}`;
}

describe('DV-46 Admin Recognition & Automatic WhatsApp Webhook', () => {
  it('treats +970, +972, and 05x representations of the same Palestinian mobile number as equivalent', () => {
    expect(palestinePhoneVariants('0598051380')).toEqual(['+970598051380', '+972598051380']);
    expect(palestinePhoneVariants('+972598051380')).toEqual(['+972598051380', '+970598051380']);
    expect(isSamePalestinePhone('+972598051380', '0598051380')).toBe(true);
    expect(isSamePalestinePhone('+970598051380', '+972598051380')).toBe(true);
    expect(isSamePalestinePhone('+970598051380', '+970599999999')).toBe(false);
  });

  it('recognizes the admin across +972, +970, and 05x and allows multi-device bootstrap login without lockout', async () => {
    const { app, bootstrapToken } = createPilotApp();

    for (const phoneVariant of ['0598051380', '+970598051380', '+972598051380']) {
      const reqRes = await app.request('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phoneVariant }),
      });
      expect(reqRes.status).toBe(200);
      const proofCookie = reqRes.headers.get('set-cookie')!.split(';')[0]!;
      const body = (await reqRes.json()) as { reference: string; bootstrapAvailable?: boolean };
      expect(body.bootstrapAvailable).toBe(true);

      const bootRes = await app.request('/api/auth/bootstrap-confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference: body.reference, token: bootstrapToken }),
      });
      expect(bootRes.status).toBe(200);

      const verifyRes = await app.request('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: proofCookie },
        body: JSON.stringify({ phone: phoneVariant, isAdultConfirmed: true }),
      });
      expect(verifyRes.status).toBe(200);
      const verifyData = (await verifyRes.json()) as { user: { role: string } };
      expect(verifyData.user.role).toBe('admin');
    }

    // Non-admin phone still cannot use bootstrap-confirm.
    const otherReq = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+970599111222' }),
    });
    const otherBody = (await otherReq.json()) as { reference: string };
    const denied = await app.request('/api/auth/bootstrap-confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference: otherBody.reference, token: bootstrapToken }),
    });
    expect(denied.status).toBe(403);
  });

  it('verifies Meta webhook challenge and auto-confirms pending challenges across +970/+972 while ignoring echoes', async () => {
    const appSecret = 'meta-app-secret-2026';
    const verifyToken = 'verify-token-2026';
    const { app, bundle, now } = createPilotApp({ webhookVerify: verifyToken, appSecret });

    // GET challenge handshake
    const badVerify = await app.request('/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=abc');
    expect(badVerify.status).toBe(403);
    const okVerify = await app.request(`/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${verifyToken}&hub.challenge=12345`);
    expect(okVerify.status).toBe(200);
    expect(await okVerify.text()).toBe('12345');

    // Start an invite sign-in using local 059... (+970...)
    const invite = issueInvite(bundle.sqlite, 'auto-wa', now);
    const reqRes = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Invitation': invite.token },
      body: JSON.stringify({ phone: '0599554433' }),
    });
    expect(reqRes.status).toBe(200);
    const proofCookie = reqRes.headers.get('set-cookie')!.split(';')[0]!;
    const { reference } = (await reqRes.json()) as { reference: string };

    // Invalid signature is rejected
    const rawPayload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                messages: [
                  { from: '972599554433', is_echo: true, type: 'text', text: { body: reference } },
                ],
              },
            },
          ],
        },
      ],
    });
    const badSig = await app.request('/api/webhooks/whatsapp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=deadbeef' },
      body: rawPayload,
    });
    expect(badSig.status).toBe(401);

    // Coexistence echo message is ignored
    const echoRes = await app.request('/api/webhooks/whatsapp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signPayload(appSecret, rawPayload) },
      body: rawPayload,
    });
    expect(echoRes.status).toBe(200);
    expect(((await echoRes.json()) as { confirmedCount: number }).confirmedCount).toBe(0);

    // Real inbound message from +972 confirms +970 challenge automatically
    const inboundPayload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                messages: [
                  { from: '972599554433', type: 'text', text: { body: `مرحباً ${reference}` } },
                ],
              },
            },
          ],
        },
      ],
    });
    const inboundRes = await app.request('/api/webhooks/whatsapp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signPayload(appSecret, inboundPayload) },
      body: inboundPayload,
    });
    expect(inboundRes.status).toBe(200);
    expect(((await inboundRes.json()) as { confirmedCount: number }).confirmedCount).toBe(1);

    // Verify succeeds immediately
    const verifyRes = await app.request('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: proofCookie, 'X-Invitation': invite.token },
      body: JSON.stringify({ phone: '0599554433', isAdultConfirmed: true }),
    });
    expect(verifyRes.status).toBe(200);
  });

  it('unblocks seller weekly settlement after a non-refund adjudicated dispute and returns cancelledCheckoutSessionIds', async () => {
    const isoHandles: IsolatedHandle[] = [];
    try {
      const ctx = createIsolatedNotificationApp(isoHandles, '2026-12-01T10:00:00.000Z');
      const { app, bundle, setIso } = ctx;
      const admin = await verifyTestUser(app, '+970599000011', 'مشرف');
      bundle.sqlite.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(admin.userId);
      const seller = await verifyTestUser(app, '+970599111111', 'بائع');
      const buyer = await verifyTestUser(app, '+970599222211', 'مشتري');

      const created = await createApprovedTestListing(app, admin.cookie, seller.cookie, {
        titleAr: 'معطف شتوي للتجربة',
        priceAgorot: 10000,
      });
      const { listingId, variantId } = created;

      // Verify DELETE /api/cart/items/:id returns cancelledCheckoutSessionIds
      const addRes = await app.request('/api/cart/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
        body: JSON.stringify({ listingId, variantId, quantity: 1 }),
      });
      expect(addRes.status).toBe(201);
      const { cartItemId } = (await addRes.json()) as { cartItemId: string };
      const holdRes = await app.request('/api/checkout/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
        body: JSON.stringify({ fulfillmentMethod: 'shop_pickup' }),
      });
      expect(holdRes.status).toBe(201);
      const { checkoutSessionId } = (await holdRes.json()) as { checkoutSessionId: string };
      const delRes = await app.request(`/api/cart/items/${cartItemId}`, {
        method: 'DELETE',
        headers: { Cookie: buyer.cookie },
      });
      expect(delRes.status).toBe(200);
      const delBody = (await delRes.json()) as { ok: boolean; cancelledCheckoutSessionIds: string[] };
      expect(delBody.cancelledCheckoutSessionIds).toEqual([checkoutSessionId]);

      // Complete a sale order and advance past return window
      const start2 = await app.request('/api/checkout/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: buyer.cookie },
        body: JSON.stringify({
          fulfillmentMethod: 'shop_pickup',
          items: [{ listingId, variantId, quantity: 1 }],
        }),
      });
      expect(start2.status).toBe(201);
      const s2 = (await start2.json()) as { checkoutSessionId: string };
      const submit = await app.request(`/api/checkout/${s2.checkoutSessionId}/submit`, {
        method: 'POST',
        headers: { Cookie: buyer.cookie },
      });
      expect(submit.status).toBe(201);
      const orderId = ((await submit.json()) as { orders: Array<{ id: string }> }).orders[0]!.id;

      await app.request(`/api/seller/orders/${orderId}/confirm`, {
        method: 'POST',
        headers: { Cookie: seller.cookie },
      });
      await app.request(`/api/admin/orders/${orderId}/arrive-hub`, {
        method: 'POST',
        headers: { Cookie: admin.cookie },
      });
      const handover = await app.request(`/api/admin/orders/${orderId}/handover`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
        body: JSON.stringify({ custodian: 'shop', actualCollectedAgorot: 10000, deliveryFeeAgorot: 0 }),
      });
      expect(handover.status).toBe(200);

      // Open dispute -> blocks settlement
      const nowRef = { value: new Date('2026-12-02T09:00:00.000Z') };
      setIso(nowRef.value.toISOString());
      const serviceDeps = { db: bundle.db, sqlite: bundle.sqlite, now: () => nowRef.value };
      const opened = openDisputeCase(serviceDeps, { id: buyer.userId, role: 'user' }, {
        orderId,
        reason: 'other',
        requestedRemedy: 'dismissed',
        detailsAr: 'استفسار بعد الاستلام للمراجعة.',
      });
      expect(opened.ok).toBe(true);
      if (!opened.ok) return;
      nowRef.value = new Date('2026-12-03T12:00:00.000Z');

      const blocked = runWeeklySettlement(serviceDeps, seller.userId);
      expect(blocked.ok).toBe(false);

      // Adjudicate with no refund (status = 'decided', refundProcessingStatus = 'not_applicable')
      const adjudicated = adjudicateDisputeCase(serviceDeps, { id: admin.userId, role: 'admin' }, opened.dispute.id, {
        decidedRemedy: 'dismissed',
        decisionSummaryAr: 'لا يوجد عيب؛ الطلب سليم.',
        overrideResponseWindow: true,
      });
      expect(adjudicated.ok).toBe(true);
      if (!adjudicated.ok) return;
      expect(adjudicated.dispute.status).toBe('decided');

      // Weekly settlement must now succeed without waiting for final_closed appeal
      const settled = runWeeklySettlement(serviceDeps, seller.userId);
      expect(settled.ok).toBe(true);

      // Owner-hours rejects impossible calendar dates
      const badDate = await app.request('/api/admin/owner-hours', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
        body: JSON.stringify({ workDate: '2026-02-31', category: 'admin', durationMinutes: 30 }),
      });
      expect(badDate.status).toBe(400);
    } finally {
      for (const { bundle, tmpDir } of isoHandles) {
        bundle.sqlite.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  });

  it('shares OTP rate limits across +970/+972, scrubs alternate audit phones on account deletion, and blocks new filter/refund edge cases', async () => {
    const { app, bundle, now } = createPilotApp();
    const invite = issueInvite(bundle.sqlite, 'rl-pair', now);
    const seq = ['+970599771122', '+972599771122', '0599771122', '+970599771122', '+972599771122'];
    let lastRef = '';
    for (const variant of seq) {
      const res = await app.request('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Invitation': invite.token, 'X-Forwarded-For': '10.1.2.3' },
        body: JSON.stringify({ phone: variant }),
      });
      expect(res.status).toBe(200);
      lastRef = ((await res.json()) as { reference: string }).reference;
    }
    const sixth = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Invitation': invite.token, 'X-Forwarded-For': '10.1.2.3' },
      body: JSON.stringify({ phone: '+970599771122' }),
    });
    expect(sixth.status).toBe(429);

    // Account deletion scrubs +972 audit/challenge rows when users.phone_e164 is stored as +970
    bundle.sqlite
      .prepare(
        `INSERT INTO users (id, phone_e164, phone_verified, is_adult_confirmed, alias_name, area, role, is_flagged, merchant_application_status, created_at)
         VALUES ('usr_del', '+970599334455', 1, 1, 'حساب للاختبار', 'جنين', 'user', 0, 'none', ?)`,
      )
      .run(now.toISOString());
    confirmSender(bundle.sqlite, lastRef, '+972599334455', now, { actor: 'whatsapp-webhook' });
    bundle.sqlite
      .prepare("INSERT INTO phone_confirmation_audit (id, challenge_id, phone_e164, staff_actor, confirmed_at) VALUES ('aud_alt', ?, '+972599334455', 'whatsapp-webhook', ?)")
      .run(lastRef, now.toISOString());
    expect(deleteAccount(bundle.sqlite, 'usr_del', now.toISOString())).toBe(true);
    const remainingAudit = bundle.sqlite
      .prepare("SELECT COUNT(*) FROM phone_confirmation_audit WHERE phone_e164 IN ('+970599334455', '+972599334455')")
      .pluck()
      .get() as number;
    const remainingOtp = bundle.sqlite
      .prepare("SELECT COUNT(*) FROM otp_challenges WHERE phone_e164 IN ('+970599771122', '+972599771122')")
      .pluck()
      .get() as number;
    expect(remainingAudit).toBe(0);
    expect(remainingOtp).toBeGreaterThan(0); // distinct phone untouched

    // isBootstrapCompleted checks both +970 and +972
    bundle.sqlite
      .prepare("INSERT INTO phone_confirmation_audit (id, challenge_id, phone_e164, staff_actor, confirmed_at) VALUES ('aud_boot', 'chg_boot', '+970598051380', 'whatsapp-webhook', ?)")
      .run(now.toISOString());
    expect(isBootstrapCompleted(bundle.sqlite, '+972598051380')).toBe(true);

    // Contact filter catches parenthesized @handle and TikTok; NaN rejected in refund planner
    expect(inspectChatMessage('تواصل معي (@jenin_shop)').allowed).toBe(false);
    expect(inspectChatMessage('ابعتلي على تيك توك').allowed).toBe(false);
    expect(
      computeProportionalRefundPlan({
        orderDeliveryFeeAgorot: 0,
        items: [{ id: 'i1', quantity: 1, unitPriceAgorot: 1000, lineTotalAgorot: 1000, commissionAgorot: 50 }],
        priorAllocations: [],
        principalAgorot: Number.NaN,
      }),
    ).toMatchObject({ ok: false, status: 400 });
  });
});
