import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { DevPhoneVerificationAdapter } from '../../src/server/adapters/phone-verification';
import { openDatabase, type DatabaseBundle } from '../../src/server/db/connection';
import { createApp } from '../../src/server/http/app';
import type { StaffReportsBundle } from '../../src/domain/reports/types';

function extractCookie(res: Response): string {
  const raw = res.headers.get('set-cookie');
  if (!raw) throw new Error('Missing cookie');
  return raw.split(';')[0]!;
}

describe('DV-05C Integration: 9 Staff Reports, Owner Hours & Anonymous Donations', () => {
  const handles: Array<{ bundle: DatabaseBundle; tmpDir: string }> = [];

  function setup(options?: { now?: () => Date }) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jenin-dv05c-'));
    const bundle = openDatabase(path.join(tmpDir, 'test.db'));

    const deps = {
      db: bundle.db,
      sqlite: bundle.sqlite,
      otpProvider: new DevPhoneVerificationAdapter({ isProduction: false }),
      imageStorage: new LocalDiskImageStorage(path.join(tmpDir, 'uploads')),
      now: options?.now ?? (() => new Date('2026-12-18T12:00:00.000Z')),
    };
    const app = createApp(deps);
    handles.push({ bundle, tmpDir });
    return { app, bundle };
  }

  afterEach(() => {
    while (handles.length > 0) {
      const h = handles.pop()!;
      h.bundle.sqlite.close();
      fs.rmSync(h.tmpDir, { recursive: true, force: true });
    }
  });

  async function verifyUser(app: ReturnType<typeof createApp>, phone: string, aliasName: string) {
    const r1 = await app.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    const { devCode } = (await r1.json()) as { devCode: string };
    const r2 = await app.request('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, code: devCode, aliasName, area: 'جنين', isAdultConfirmed: true }),
    });
    const { user } = (await r2.json()) as { user: { id: string } };
    return { cookie: extractCookie(r2), userId: user.id };
  }

  function seedMarketplaceData(sqlite: DatabaseBundle['sqlite'], staffId: string, buyerId: string) {
    const t = '2026-12-10T10:00:00.000Z';
    const t2 = '2026-12-11T10:00:00.000Z';
    const t3 = '2026-12-12T10:00:00.000Z';

    sqlite.exec(`
      INSERT INTO users (id, phone_e164, phone_verified, is_adult_confirmed, role, alias_name, area, is_approved_merchant, shop_name, created_at)
      VALUES
        ('u_seller1', '+970591000011', 1, 1, 'user', 'بائع شخصي', 'جنين', 0, NULL, '${t}'),
        ('u_merch1', '+970591000012', 1, 1, 'user', 'تاجر جنين', 'جنين', 1, 'محل الأناقة', '${t}'),
        ('u_donor_secret', '+970591000099', 1, 1, 'user', 'المتبرع السري للغاية', 'جنين', 0, NULL, '${t}'),
        ('u_recip_secret', '+970591000098', 1, 1, 'user', 'المستفيد السري للغاية', 'جنين', 0, NULL, '${t}');

      INSERT INTO listings (
        id, seller_id, seller_channel, listing_type, service_mode, category, title_ar, description_ar,
        color_ar, size_label, size_type, condition, price_agorot, fee_rate_bps, expected_fee_agorot,
        expected_proceeds_agorot, area, moderation_status, normalized_text, expires_at, created_at, updated_at
      ) VALUES
        ('lst_sale1', 'u_seller1', 'personal', 'sale', 'self', 'jackets', 'جاكيت صوف', 'وصف', 'أسود', 'L', 'letter', 'good', 10000, 500, 500, 9500, 'جنين', 'active', 'جاكيت', '2027-02-01T00:00:00.000Z', '${t}', '${t}'),
        ('lst_sale2', 'u_merch1', 'merchant', 'sale', 'managed', 'dresses', 'فستان سهرة', 'وصف', 'أخضر', 'M', 'letter', 'new_with_tags', 20000, 2000, 4000, 16000, 'جنين', 'active', 'فستان', '2027-02-01T00:00:00.000Z', '${t}', '${t}'),
        ('lst_don1', 'u_donor_secret', 'personal', 'donation', 'self', 'jackets', 'معطف شتوي للتبرع السري', 'وصف', 'أزرق', 'M', 'letter', 'good', 0, 0, 0, 0, 'جنين', 'active', 'معطف', '2027-01-10T00:00:00.000Z', '${t}', '${t}');

      INSERT INTO listing_variants (id, listing_id, size_label, color_ar, physical_stock, created_at)
      VALUES
        ('var_1', 'lst_sale1', 'L', 'أسود', 2, '${t}'),
        ('var_2', 'lst_sale2', 'M', 'أخضر', 1, '${t}'),
        ('var_d1', 'lst_don1', 'M', 'أزرق', 1, '${t}');

      INSERT INTO checkout_sessions (id, buyer_id, fulfillment_method, status, items_snapshot_json, expires_at, created_at, updated_at)
      VALUES ('cs_1', '${buyerId}', 'shop_pickup', 'submitted', '[]', '${t}', '${t}', '${t}');

      INSERT INTO orders (
        id, checkout_group_id, checkout_session_id, buyer_id, seller_id, seller_channel, service_mode,
        fulfillment_method, status, payment_status, subtotal_agorot, delivery_fee_agorot, commission_rate_bps,
        commission_agorot, seller_proceeds_agorot, confirm_by_at, ready_by_at, confirmed_at, confirmed_late,
        custody_status, arrived_at_hub_at, handed_over_at, is_disputed, created_at, updated_at
      ) VALUES
        ('ord_1', 'grp_1', 'cs_1', '${buyerId}', 'u_seller1', 'personal', 'self', 'shop_pickup', 'completed', 'collected', 10000, 0, 500, 500, 9500, '${t2}', '${t3}', '${t}', 0, 'handed_over', '${t2}', '${t2}', 0, '${t}', '${t2}'),
        ('ord_2', 'grp_2', 'cs_1', '${buyerId}', 'u_merch1', 'merchant', 'managed', 'hub_delivery', 'completed', 'partially_refunded', 20000, 1500, 2000, 4000, 16000, '${t2}', '${t3}', '${t2}', 1, 'handed_over', '${t2}', '${t3}', 1, '${t}', '${t3}'),
        ('ord_3', 'grp_3', 'cs_1', '${buyerId}', 'u_seller1', 'personal', 'self', 'direct_courier', 'cancelled', 'outstanding', 5000, 1500, 500, 250, 4750, '${t2}', '${t3}', NULL, 0, 'cancelled', NULL, NULL, 0, '${t}', '${t2}');

      INSERT INTO order_items (id, order_id, listing_id, variant_id, title_ar_snapshot, size_label, color_ar, quantity, unit_price_agorot, line_total_agorot, commission_rate_bps, commission_agorot)
      VALUES
        ('oi_1', 'ord_1', 'lst_sale1', 'var_1', 'جاكيت صوف', 'L', 'أسود', 1, 10000, 10000, 500, 500),
        ('oi_2', 'ord_2', 'lst_sale2', 'var_2', 'فستان سهرة', 'M', 'أخضر', 1, 20000, 20000, 2000, 4000);

      INSERT INTO inspection_requests (id, listing_id, variant_id, requester_id, seller_id, status, fee_agorot, finding, fee_payer, fee_collection_status, created_at, updated_at)
      VALUES
        ('insp_1', 'lst_sale1', 'var_1', '${buyerId}', 'u_seller1', 'proceeded', 500, 'match', 'requester', 'collected_cash', '${t}', '${t2}'),
        ('insp_2', 'lst_sale2', 'var_2', '${buyerId}', 'u_merch1', 'declined', 500, 'material_mismatch', 'seller', 'deducted_seller_ledger', '${t}', '${t2}');

      INSERT INTO dispute_cases (id, order_id, buyer_id, seller_id, opened_by_id, opened_by_role, reason, requested_remedy, details_ar, disputed_amount_agorot, status, response_due_at, decided_remedy, decided_refund_agorot, appeal_count, created_at, updated_at)
      VALUES ('dsp_1', 'ord_2', '${buyerId}', 'u_merch1', '${buyerId}', 'buyer', 'undisclosed_defect', 'partial_refund', 'عيب غير مذكور', 5000, 'decided', '${t3}', 'partial_refund', 5000, 0, '${t2}', '${t3}');

      INSERT INTO dispute_holds (id, order_id, seller_id, opened_by_id, amount_agorot, reason, status, opened_at)
      VALUES ('dh_1', 'ord_2', 'u_merch1', '${buyerId}', 5000, 'نزاع', 'active', '${t2}');

      INSERT INTO refund_allocations (id, order_id, order_item_id, refunded_qty, principal_agorot, delivery_refund_agorot, commission_reversed_agorot, created_at)
      VALUES ('ra_1', 'ord_2', 'oi_2', 1, 5000, 0, 1000, '${t3}');

      INSERT INTO buyer_reliability_events (id, buyer_id, order_id, event_type, fault_source, counts_against_reliability, notes_ar, recorded_by_id, created_at)
      VALUES
        ('bre_1', '${buyerId}', 'ord_3', 'unjustified_refusal', 'buyer', 1, 'رفض بدون سبب', '${staffId}', '${t2}'),
        ('bre_2', '${buyerId}', 'ord_2', 'justified_refusal', 'seller_defect', 0, 'عيب فعلي', '${staffId}', '${t2}');

      INSERT INTO cash_collection_events (id, order_id, event_type, custodian, receipt_ref, expected_agorot, actual_agorot, delivery_fee_agorot, variance_agorot, recorded_by_id, created_at)
      VALUES
        ('cc_1', 'ord_1', 'shop_receipt', 'shop', 'RCP-1', 10000, 10000, 0, 0, '${staffId}', '${t2}'),
        ('cc_2', 'ord_2', 'courier_collection', 'courier', 'RCP-2', 21500, 21000, 1500, -500, '${staffId}', '${t3}');

      INSERT INTO weekly_settlements (
        id, seller_id, cutoff_at, payout_method, gross_agorot, refunds_agorot, commission_net_agorot,
        inspection_deductions_agorot, inbound_deductions_agorot, pending_eligibility_agorot,
        disputed_held_agorot, payable_agorot, transfer_fee_agorot, net_disbursed_agorot,
        reconciliation_diff_agorot, status, created_at
      ) VALUES ('stl_1', 'u_seller1', '${t3}', 'cash_shop', 10000, 0, 500, 0, 0, 0, 0, 9500, 0, 9500, 0, 'paid', '${t3}');

      INSERT INTO order_reviews (id, order_id, reviewer_id, reviewee_id, reviewer_role, visibility, overall_rating, window_expires_at, revealed_at, moderation_status, created_at, updated_at)
      VALUES ('rev_1', 'ord_1', '${buyerId}', 'u_seller1', 'buyer_to_seller', 'public_seller', 5, '${t3}', '${t3}', 'published', '${t2}', '${t3}');

      INSERT INTO donation_requests (id, listing_id, donor_id, requester_id, status, created_at, updated_at)
      VALUES
        ('dr_1', 'lst_don1', 'u_donor_secret', 'u_recip_secret', 'completed', '${t2}', '${t2}'),
        ('dr_2', 'lst_don1', 'u_donor_secret', '${buyerId}', 'pending', '${t2}', '${t2}');
    `);
  }

  it('enforces staff-only access on reports and owner hours endpoints', async () => {
    const { app } = setup();
    const regular = await verifyUser(app, '+970591111111', 'مستخدم عادي');

    expect((await app.request('/api/admin/staff-reports')).status).toBe(401);
    expect((await app.request('/api/admin/owner-hours')).status).toBe(401);

    const userRep = await app.request('/api/admin/staff-reports', {
      headers: { Cookie: regular.cookie },
    });
    expect(userRep.status).toBe(403);

    const userPost = await app.request('/api/admin/owner-hours', {
      method: 'POST',
      headers: { Cookie: regular.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ workDate: '2026-12-12', category: 'intake_inspection', durationMinutes: 60 }),
    });
    expect(userPost.status).toBe(403);
  });

  it('computes all 9 staff reports accurately, logs owner hours, and guarantees donation anonymity', async () => {
    const { app, bundle } = setup();
    const staff = await verifyUser(app, '+970592222222', 'المالك المشرف');
    bundle.sqlite.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(staff.userId);
    const buyer = await verifyUser(app, '+970593333333', 'مشتري متكرر');

    seedMarketplaceData(bundle.sqlite, staff.userId, buyer.userId);

    // Log owner hours (2h + ₪10 expense) and volunteer dev hours (1h)
    const h1 = await app.request('/api/admin/owner-hours', {
      method: 'POST',
      headers: { Cookie: staff.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ workDate: '2026-12-12', category: 'intake_inspection', durationMinutes: 120, expenseAgorot: 1000, notesAr: 'فحص واستلام قطع' }),
    });
    expect(h1.status).toBe(201);
    const h2 = await app.request('/api/admin/owner-hours', {
      method: 'POST',
      headers: { Cookie: staff.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ workDate: '2026-12-12', category: 'volunteer_dev', durationMinutes: 60, expenseAgorot: 0, notesAr: 'تطوير التقارير' }),
    });
    expect(h2.status).toBe(201);
    const { entry: createdVolunteer } = (await h2.json()) as { entry: { id: string } };

    const listHoursRes = await app.request('/api/admin/owner-hours?from=2026-12-01&to=2026-12-31', {
      headers: { Cookie: staff.cookie },
    });
    expect(listHoursRes.status).toBe(200);
    const listHoursData = (await listHoursRes.json()) as { entries: Array<{ id: string }> };
    expect(listHoursData.entries).toHaveLength(2);

    const res = await app.request('/api/admin/staff-reports?from=2026-12-01&to=2026-12-31', {
      headers: { Cookie: staff.cookie },
    });
    expect(res.status).toBe(200);
    const rawText = await res.text();
    const body = JSON.parse(rawText) as StaffReportsBundle;

    // 1. Commercial revenue: GMV 30000, refund 5000 => NMV 25000; standard fee 500 + managed 4000 + insp 1000 - revComm 1000 = 4500
    expect(body.reports.commercial_revenue.completedPaidOrdersCount).toBe(2);
    expect(body.reports.commercial_revenue.grossMerchandiseAgorot).toBe(30000);
    expect(body.reports.commercial_revenue.netMerchandiseAgorot).toBe(25000);
    expect(body.reports.commercial_revenue.netFeeRevenueAgorot).toBe(4500);
    expect(body.reports.commercial_revenue.effectiveTakeRatePct).toBe(18);

    // 2. Marketplace inventory
    expect(body.reports.marketplace_inventory.availableListingsCount).toBe(2);
    expect(body.reports.marketplace_inventory.soldListingsCount).toBe(2);
    expect(body.reports.marketplace_inventory.sellThrough.ratePct).toBe(100);

    // 3. Buyer/seller retention & satisfaction
    expect(body.reports.buyer_seller_retention.participatingMerchantsCount).toBe(1);
    expect(body.reports.buyer_seller_retention.repeatBuyersCount).toBe(1);
    expect(body.reports.buyer_seller_retention.averageSellerRating).toBe(5);

    // 4. Delivery SLA & refusals
    expect(body.reports.delivery_sla_refusals.shopPickupCompletedCount).toBe(1);
    expect(body.reports.delivery_sla_refusals.hubDeliveryCompletedCount).toBe(1);
    expect(body.reports.delivery_sla_refusals.lateSellerConfirmationsCount).toBe(1);
    expect(body.reports.delivery_sla_refusals.refusals.unjustifiedRefusals).toBe(1);
    expect(body.reports.delivery_sla_refusals.refusals.justifiedRefusals).toBe(1);

    // 5. Inspection rates
    expect(body.reports.inspection_rates.completedReportsCount).toBe(2);
    expect(body.reports.inspection_rates.passRate.ratePct).toBe(50);
    expect(body.reports.inspection_rates.mismatchRate.ratePct).toBe(50);
    expect(body.reports.inspection_rates.collectedInspectionFeesAgorot).toBe(1000);

    // 6. Disputes & refunds
    expect(body.reports.disputes_refunds.totalDisputesCount).toBe(1);
    expect(body.reports.disputes_refunds.activeDisputedHeldAgorot).toBe(5000);
    expect(body.reports.disputes_refunds.totalRefundedPrincipalAgorot).toBe(5000);

    // 7. Cash & settlement reconciliation
    expect(body.reports.cash_settlement_reconciliation.cashVarianceAgorot).toBe(-500);
    expect(body.reports.cash_settlement_reconciliation.settlements.paidCount).toBe(1);
    expect(body.reports.cash_settlement_reconciliation.settlements.unreconciledCount).toBe(0);

    // 8. Owner time & capacity: net fees 4500 - expense 1000 = 3500 over 2 owner hours => 1750 agorot/hr
    expect(body.reports.owner_time_capacity.ownerMinutes).toBe(120);
    expect(body.reports.owner_time_capacity.volunteerDevMinutes).toBe(60);
    expect(body.reports.owner_time_capacity.operatingIncomeAgorot).toBe(3500);
    expect(body.reports.owner_time_capacity.earningsPerOwnerHourAgorot).toBe(1750);

    // 9. Anonymous donations: counts only, ZERO identities or titles!
    expect(body.reports.anonymous_donations.requestsTableAvailable).toBe(true);
    expect(body.reports.anonymous_donations.participatingDonorsCount).toBe(1);
    expect(body.reports.anonymous_donations.completedDonationsCount).toBe(1);
    expect(body.reports.anonymous_donations.pendingRequestsCount).toBe(1);
    expect(body.reports.anonymous_donations.uniqueRequestersCount).toBe(2);

    expect(rawText).not.toContain('u_donor_secret');
    expect(rawText).not.toContain('u_recip_secret');
    expect(rawText).not.toContain('المتبرع السري للغاية');
    expect(rawText).not.toContain('المستفيد السري للغاية');
    expect(rawText).not.toContain('معطف شتوي للتبرع السري');

    // Delete volunteer entry and confirm removal
    const delRes = await app.request(`/api/admin/owner-hours/${createdVolunteer.id}`, {
      method: 'DELETE',
      headers: { Cookie: staff.cookie },
    });
    expect(delRes.status).toBe(200);
  });

  it('handles cash outflows, cohort-aligned GMV/refunds, expiry/pre-custody exclusions, and anonymous donation accuracy', async () => {
    const { app, bundle } = setup({ now: () => new Date('2026-12-18T12:00:00.000Z') });
    const staff = await verifyUser(app, '+970594444444', 'مشرف');
    bundle.sqlite.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(staff.userId);
    const buyer = await verifyUser(app, '+970595555555', 'مشتري اختبار');

    const nov = '2026-11-20T10:00:00.000Z';
    const nov28 = '2026-11-28T10:00:00.000Z';
    const dec05 = '2026-12-05T10:00:00.000Z';
    const dec10 = '2026-12-10T10:00:00.000Z';
    const dec11 = '2026-12-11T10:00:00.000Z';
    const dec12 = '2026-12-12T10:00:00.000Z';
    const dec15 = '2026-12-15T10:00:00.000Z';
    const jan03 = '2027-01-03T10:00:00.000Z';

    bundle.sqlite.exec(`
      INSERT INTO users (id, phone_e164, phone_verified, is_adult_confirmed, role, alias_name, area, is_approved_merchant, shop_name, created_at)
      VALUES
        ('u_s1', '+970596000001', 1, 1, 'user', 'بائع نشط', 'جنين', 0, NULL, '${nov}'),
        ('u_s_exp', '+970596000002', 1, 1, 'user', 'بائع منتهي', 'جنين', 0, NULL, '${nov}'),
        ('u_don_priv', '+970596000003', 1, 1, 'user', 'متبرع خاص جداً', 'جنين', 0, NULL, '${nov}'),
        ('u_rec_1', '+970596000004', 1, 1, 'user', 'مستفيد أول خاص', 'جنين', 0, NULL, '${nov}'),
        ('u_rec_2', '+970596000005', 1, 1, 'user', 'مستفيد ثاني خاص', 'جنين', 0, NULL, '${nov}'),
        ('u_rec_3', '+970596000006', 1, 1, 'user', 'مستفيد ثالث خاص', 'جنين', 0, NULL, '${nov}'),
        ('u_rec_4', '+970596000007', 1, 1, 'user', 'مستفيد رابع خاص', 'جنين', 0, NULL, '${nov}');

      INSERT INTO listings (
        id, seller_id, seller_channel, listing_type, service_mode, category, title_ar, description_ar,
        color_ar, size_label, size_type, condition, price_agorot, fee_rate_bps, expected_fee_agorot,
        expected_proceeds_agorot, area, moderation_status, normalized_text, expires_at, created_at, updated_at
      ) VALUES
        -- Active non-expired sale listing
        ('lst_act', 'u_s1', 'personal', 'sale', 'self', 'jackets', 'معطف نشط', 'وصف', 'أسود', 'L', 'letter', 'good', 10000, 500, 500, 9500, 'جنين', 'active', 'معطف', '2027-01-15T00:00:00.000Z', '${nov28}', '${nov28}'),
        -- Active-status but EXPIRED sale listing (expires_at <= controlled now 2026-12-18T12:00:00Z)
        ('lst_exp', 'u_s_exp', 'personal', 'sale', 'self', 'jackets', 'معطف منتهي', 'وصف', 'بني', 'M', 'letter', 'good', 8000, 500, 400, 7600, 'جنين', 'active', 'معطف', '2026-12-18T11:59:59.000Z', '${dec10}', '${dec10}'),
        -- Donation listings:
        -- 1) Active, non-expired, no selected/completed request -> counts as active
        ('don_active', 'u_don_priv', 'personal', 'donation', 'self', 'jackets', 'تبرع نشط سري', 'وصف', 'أزرق', 'M', 'letter', 'good', 0, 0, 0, 0, 'جنين', 'active', 'تبرع', '2027-01-10T00:00:00.000Z', '${dec10}', '${dec10}'),
        -- 2) Active status but expired -> excluded from active
        ('don_expired', 'u_don_priv', 'personal', 'donation', 'self', 'jackets', 'تبرع منتهي سري', 'وصف', 'أحمر', 'S', 'letter', 'good', 0, 0, 0, 0, 'جنين', 'active', 'تبرع', '2026-12-18T10:00:00.000Z', '${dec10}', '${dec10}'),
        -- 3) Active status, non-expired, but has selected request -> excluded from active
        ('don_selected', 'u_don_priv', 'personal', 'donation', 'self', 'dresses', 'تبرع محجوز سري', 'وصف', 'أخضر', 'M', 'letter', 'good', 0, 0, 0, 0, 'جنين', 'active', 'تبرع', '2027-01-10T00:00:00.000Z', '${dec10}', '${dec10}'),
        -- 4) Prior-period (Nov) donation listing in 'shoes' completed in Dec -> appears in byCategory!
        ('don_prior_shoes', 'u_don_priv', 'personal', 'donation', 'self', 'shoes', 'حذاء تبرع سابق سري', 'وصف', 'أبيض', '42', 'numeric', 'good', 0, 0, 0, 0, 'جنين', 'active', 'حذاء', '2027-01-10T00:00:00.000Z', '${nov}', '${nov}');

      INSERT INTO listing_variants (id, listing_id, size_label, color_ar, physical_stock, created_at)
      VALUES
        ('var_act', 'lst_act', 'L', 'أسود', 3, '${dec10}'),
        ('var_exp', 'lst_exp', 'M', 'بني', 5, '${dec10}');

      INSERT INTO checkout_sessions (id, buyer_id, fulfillment_method, status, items_snapshot_json, expires_at, created_at, updated_at)
      VALUES ('cs_adv', '${buyer.userId}', 'shop_pickup', 'submitted', '[]', '${dec10}', '${dec10}', '${dec10}');

      -- Inventory reservations on var_act: 1 active non-expired (qty 1), 1 active EXPIRED (qty 2)
      INSERT INTO inventory_reservations (id, listing_id, variant_id, kind, holder_user_id, checkout_session_id, qty, status, expires_at, created_at, updated_at)
      VALUES
        ('res_live', 'lst_act', 'var_act', 'checkout_hold', '${buyer.userId}', 'cs_adv', 1, 'active', '2026-12-18T13:00:00.000Z', '${dec15}', '${dec15}'),
        ('res_stale', 'lst_act', 'var_act', 'checkout_hold', '${buyer.userId}', 'cs_adv', 2, 'active', '2026-12-18T11:00:00.000Z', '${dec15}', '${dec15}');

      -- Orders:
      -- 1) ord_cross_in: created Nov 28, completed (handed_over_at) Dec 05 -> IN Dec GMV cohort (10000, fee 500, delivery 1000)
      -- 2) ord_full_ref: created Dec 10, completed Dec 11, FULLY refunded Jan 03 -> IN Dec GMV cohort (15000, fee 750, delivery 1500),
      --    refund allocation in Jan 03 MUST align with Dec cohort (principal 15000, delivery_refund 1500, comm_rev 750),
      --    and EXCLUDED from paid count, AOV, AIV, minutesPerCompletedOrder, and soldListingsCount!
      -- 3) ord_prior_ref: completed Nov 25, refunded Dec 12 -> NOT in Dec GMV cohort, so its Dec refund MUST NOT pollute Dec commercial revenue!
      -- 4) ord_precustody: created Dec 10, cancelled pre_custody_cancel -> EXCLUDED from attemptedDeliveriesCount!
      -- 5) ord_delay_cancel: created Dec 10, cancelled buyer_delay_cancel -> EXCLUDED from attemptedDeliveriesCount!
      -- 6) ord_refused_del: created Dec 10, arrived at hub Dec 11, cancelled after refusal -> INCLUDED in attemptedDeliveriesCount!
      INSERT INTO orders (
        id, checkout_group_id, checkout_session_id, buyer_id, seller_id, seller_channel, service_mode,
        fulfillment_method, status, payment_status, subtotal_agorot, delivery_fee_agorot, commission_rate_bps,
        commission_agorot, seller_proceeds_agorot, confirm_by_at, ready_by_at, confirmed_at, confirmed_late,
        custody_status, arrived_at_hub_at, handed_over_at, cancellation_type, is_disputed, created_at, updated_at
      ) VALUES
        ('ord_cross_in', 'g1', 'cs_adv', '${buyer.userId}', 'u_s1', 'personal', 'self', 'hub_delivery', 'completed', 'collected', 10000, 1000, 500, 500, 9500, '${nov28}', '${dec05}', '${nov28}', 0, 'handed_over', '${dec05}', '${dec05}', NULL, 0, '${nov28}', '${dec05}'),
        ('ord_full_ref', 'g2', 'cs_adv', '${buyer.userId}', 'u_s1', 'personal', 'self', 'hub_delivery', 'completed', 'refunded', 15000, 1500, 500, 750, 14250, '${dec10}', '${dec11}', '${dec10}', 0, 'refunded', '${dec11}', '${dec11}', 'full_refund', 0, '${dec10}', '${jan03}'),
        ('ord_prior_ref', 'g3', 'cs_adv', '${buyer.userId}', 'u_s1', 'personal', 'self', 'shop_pickup', 'completed', 'partially_refunded', 20000, 0, 500, 1000, 19000, '${nov}', '${nov}', '${nov}', 0, 'handed_over', '${nov}', '${nov}', 'partial_refund', 0, '${nov}', '${dec12}'),
        ('ord_precustody', 'g4', 'cs_adv', '${buyer.userId}', 'u_s1', 'personal', 'self', 'shop_pickup', 'cancelled', 'outstanding', 4000, 0, 500, 200, 3800, '${dec11}', '${dec12}', NULL, 0, 'cancelled', NULL, NULL, 'pre_custody_cancel', 0, '${dec10}', '${dec10}'),
        ('ord_delay_cancel', 'g5', 'cs_adv', '${buyer.userId}', 'u_s1', 'personal', 'self', 'hub_delivery', 'cancelled', 'outstanding', 4000, 1500, 500, 200, 3800, '${dec11}', '${dec12}', NULL, 0, 'cancelled', NULL, NULL, 'buyer_delay_cancel', 0, '${dec10}', '${dec11}'),
        ('ord_refused_del', 'g6', 'cs_adv', '${buyer.userId}', 'u_s1', 'personal', 'self', 'hub_delivery', 'cancelled', 'outstanding', 6000, 1500, 500, 300, 5700, '${dec11}', '${dec12}', '${dec10}', 0, 'cancelled', '${dec11}', NULL, NULL, 0, '${dec10}', '${dec12}');

      INSERT INTO order_items (id, order_id, listing_id, variant_id, title_ar_snapshot, size_label, color_ar, quantity, unit_price_agorot, line_total_agorot, commission_rate_bps, commission_agorot)
      VALUES
        ('oi_cross_in', 'ord_cross_in', 'lst_act', 'var_act', 'معطف نشط', 'L', 'أسود', 2, 5000, 10000, 500, 500),
        ('oi_full_ref', 'ord_full_ref', 'lst_exp', 'var_exp', 'معطف منتهي', 'M', 'بني', 1, 15000, 15000, 500, 750),
        ('oi_prior_ref', 'ord_prior_ref', 'lst_act', 'var_act', 'معطف نشط', 'L', 'أسود', 1, 20000, 20000, 500, 1000);

      INSERT INTO refund_allocations (id, order_id, order_item_id, refunded_qty, principal_agorot, delivery_refund_agorot, commission_reversed_agorot, created_at)
      VALUES
        -- Refund for Dec-completed ord_full_ref happens in Jan -> must apply to Dec cohort
        ('ra_full_jan', 'ord_full_ref', 'oi_full_ref', 1, 15000, 1500, 750, '${jan03}'),
        -- Refund for Nov-completed ord_prior_ref happens in Dec -> must NOT apply to Dec commercial revenue
        ('ra_prior_dec', 'ord_prior_ref', 'oi_prior_ref', 1, 8000, 0, 400, '${dec12}');

      -- Cash collection events: inflows + positive buyer_refund and seller_payout outflows
      INSERT INTO cash_collection_events (id, order_id, event_type, custodian, receipt_ref, expected_agorot, actual_agorot, delivery_fee_agorot, variance_agorot, recorded_by_id, created_at)
      VALUES
        ('cc_in_shop', 'ord_cross_in', 'shop_receipt', 'shop', 'RCP-S1', 11000, 11000, 1000, 0, '${staff.userId}', '${dec05}'),
        ('cc_in_cour', 'ord_full_ref', 'courier_collection', 'courier', 'RCP-C1', 16500, 16000, 1500, -500, '${staff.userId}', '${dec11}'),
        ('cc_out_ref', 'ord_full_ref', 'buyer_refund', 'shop', 'RFD-1', 5000, 5200, 0, 200, '${staff.userId}', '${dec12}'),
        ('cc_out_pay', NULL, 'seller_payout', 'shop', 'PAY-1', 4000, 4000, 0, 0, '${staff.userId}', '${dec15}');

      -- Donation requests in Dec: 1 completed (on prior-period shoes listing), 1 selected, 1 declined, 1 cancelled, 1 released
      INSERT INTO donation_requests (id, listing_id, donor_id, requester_id, status, completed_at, created_at, updated_at)
      VALUES
        ('dr_comp', 'don_prior_shoes', 'u_don_priv', 'u_rec_1', 'completed', '${dec12}', '${dec11}', '${dec12}'),
        ('dr_sel', 'don_selected', 'u_don_priv', 'u_rec_2', 'selected', NULL, '${dec11}', '${dec11}'),
        ('dr_dec', 'don_active', 'u_don_priv', 'u_rec_3', 'declined', NULL, '${dec11}', '${dec11}'),
        ('dr_can', 'don_active', 'u_don_priv', 'u_rec_4', 'cancelled', NULL, '${dec12}', '${dec12}'),
        ('dr_rel', 'don_active', 'u_don_priv', '${buyer.userId}', 'released', NULL, '${dec12}', '${dec12}');
    `);

    // Log 60 owner minutes in Dec to verify minutesPerCompletedOrder excludes fully refunded order
    const hRes = await app.request('/api/admin/owner-hours', {
      method: 'POST',
      headers: { Cookie: staff.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ workDate: '2026-12-12', category: 'order_fulfillment', durationMinutes: 60 }),
    });
    expect(hRes.status).toBe(201);

    const res = await app.request('/api/admin/staff-reports?from=2026-12-01&to=2026-12-31', {
      headers: { Cookie: staff.cookie },
    });
    expect(res.status).toBe(200);
    const rawText = await res.text();
    const body = JSON.parse(rawText) as StaffReportsBundle;

    // 1. Commercial revenue:
    // Cohort = ord_cross_in (10000, 2 items, fee 500, deliv 1000) + ord_full_ref (15000, fully refunded, fee 750, deliv 1500)
    // Refund cohort = ra_full_jan (15000 principal, 1500 delivery refund, 750 comm reversed); ra_prior_dec excluded!
    const cr = body.reports.commercial_revenue;
    expect(cr.grossMerchandiseAgorot).toBe(25000);
    expect(cr.refundedPrincipalAgorot).toBe(15000);
    expect(cr.netMerchandiseAgorot).toBe(10000);
    expect(cr.completedPaidOrdersCount).toBe(1);
    expect(cr.completedItemsCount).toBe(2);
    expect(cr.averageOrderValueAgorot).toBe(10000);
    expect(cr.averageItemValueAgorot).toBe(5000);
    expect(cr.reversedCommissionAgorot).toBe(750);
    expect(cr.netFeeRevenueAgorot).toBe(500);
    expect(cr.passedThroughDeliveryAgorot).toBe(1000); // 1000 + 1500 - 1500 delivery refund

    // Owner time KPI excludes fully refunded order: 60 mins / 1 paid order = 60
    expect(body.reports.owner_time_capacity.minutesPerCompletedOrder).toBe(60);

    // 2. Inventory excludes expired listing (lst_exp) and expired reservation (res_stale)
    const inv = body.reports.marketplace_inventory;
    expect(inv.availableListingsCount).toBe(1);
    expect(inv.totalPhysicalUnits).toBe(3);
    expect(inv.availableUnits).toBe(2); // 3 physical - 1 live reservation (stale qty 2 ignored)
    expect(inv.soldListingsCount).toBe(1); // ord_full_ref excluded
    expect(inv.avgTimeToSaleHours).toBe(168); // 7 days (nov28 -> dec05); ord_full_ref (24h) excluded!
    expect(body.reports.buyer_seller_retention.activeSellersCount).toBe(1); // u_s_exp excluded

    // 3. Delivery SLA excludes pre_custody_cancel and buyer_delay_cancel from attemptedDeliveriesCount
    // In Dec created_at: ord_full_ref (completed), ord_precustody (pre-custody), ord_delay_cancel (pre-custody), ord_refused_del (arrived at hub then cancelled)
    const del = body.reports.delivery_sla_refusals;
    expect(del.cancelledOrdersCount).toBe(3);
    expect(del.attemptedDeliveriesCount).toBe(2); // ord_full_ref + ord_refused_del (excludes 2 pre-custody cancels)
    expect(del.deliverySuccessRate).toEqual({ numerator: 1, denominator: 2, ratePct: 50 });

    // 4. Cash reconciliation subtracts positive buyer_refund and seller_payout outflows & preserves signed variance
    const cash = body.reports.cash_settlement_reconciliation;
    // shop: +11000 - 5000 - 4000 = 2000 expected; +11000 - 5200 - 4000 = 1800 actual; variance = -200
    // courier: +16500 expected; +16000 actual; variance = -500
    expect(cash.expectedCashAgorot).toBe(18500);
    expect(cash.actualCashAgorot).toBe(17800);
    expect(cash.cashVarianceAgorot).toBe(-700);
    const shopRow = cash.byCustodian.find((c) => c.custodian === 'shop');
    expect(shopRow).toEqual({
      custodian: 'shop',
      eventsCount: 3,
      expectedAgorot: 2000,
      actualAgorot: 1800,
      varianceAgorot: -200,
    });

    // 5. Anonymous donations:
    // Active excludes don_expired (expired), don_selected (selected), don_prior_shoes (completed) -> only don_active (1)
    // Denominator includes all 5 requests (completed + selected + declined + cancelled + released)
    // byCategory includes 'shoes' completion from prior-period listing!
    const don = body.reports.anonymous_donations;
    expect(don.activeDonationListingsCount).toBe(1);
    expect(don.completedDonationsCount).toBe(1);
    expect(don.completionRate).toEqual({ numerator: 1, denominator: 5, ratePct: 20 });
    expect(don.byCategory).toContainEqual({
      category: 'shoes',
      listingsCount: 0,
      completedCount: 1,
    });

    // Anonymity preserved
    expect(rawText).not.toContain('u_don_priv');
    expect(rawText).not.toContain('u_rec_1');
    expect(rawText).not.toContain('متبرع خاص جداً');
    expect(rawText).not.toContain('حذاء تبرع سابق سري');
  });
});
