import { expect, it, onTestFinished } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { seedDatabase } from '../../src/server/db/seed';
import { LocalDiskImageStorage } from '../../src/server/adapters/image-storage';
import { deleteAccount } from '../../src/server/services/account-deletion';
import { createIsolatedNotificationApp, type IsolatedHandle } from './dv05b-test-helpers';

const seller = 'usr_merchant_yasmeen';
const buyer = 'usr_seller_layla';
const now = '2026-12-10T12:00:00.000Z';
const later = '2026-12-12T12:00:00.000Z';

async function fixture() {
  const handles: IsolatedHandle[] = [];
  const { bundle } = createIsolatedNotificationApp(handles);
  const root = handles[0]!.tmpDir;
  onTestFinished(() => {
    bundle.sqlite.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await seedDatabase({ ...bundle, imageStorage: new LocalDiskImageStorage(path.join(root, 'uploads')) });
  return bundle.sqlite;
}

it('preserves paid settlement history without requiring an allocation for the payout itself', async () => {
  const db = await fixture();
  db.exec(`INSERT INTO weekly_settlements (id,seller_id,cutoff_at,payout_method,gross_agorot,refunds_agorot,
    commission_net_agorot,inspection_deductions_agorot,inbound_deductions_agorot,pending_eligibility_agorot,
    disputed_held_agorot,payable_agorot,net_disbursed_agorot,reconciliation_diff_agorot,status,created_at)
    VALUES ('s','${seller}','${now}','cash_shop',500,0,0,0,0,0,0,500,500,0,'ready','${now}')`);
  expect(deleteAccount(db, seller, now)).toBe(false);
  db.exec(`UPDATE weekly_settlements SET status='paid';
    INSERT INTO ledger_entries (id,seller_id,settlement_id,entry_type,amount_agorot,eligible_at,
      policy_snapshot_json,description_ar,created_at) VALUES
      ('p','${seller}','s','payout_disbursed',-500,'${now}','{}','paid','${now}')`);
  expect(deleteAccount(db, seller, now)).toBe(true);
  expect(db.prepare('SELECT amount_agorot FROM ledger_entries').pluck().get()).toBe(-500);
  expect(db.prepare("SELECT 1 FROM listings WHERE seller_id=? AND moderation_status='active'").get(seller)).toBeUndefined();
});

it.each(['mutual_agreement', 'final_closed'])('preserves %s and respects a partial refund window', async status => {
  const db = await fixture();
  db.exec(`INSERT INTO checkout_sessions (id,buyer_id,fulfillment_method,status,items_snapshot_json,expires_at,created_at,updated_at)
    VALUES ('c','${buyer}','shop_pickup','submitted','[]','${now}','${now}','${now}');
    INSERT INTO orders (id,checkout_group_id,checkout_session_id,buyer_id,seller_id,seller_channel,service_mode,
    fulfillment_method,status,subtotal_agorot,commission_rate_bps,commission_agorot,seller_proceeds_agorot,
    confirm_by_at,ready_by_at,handed_over_at,refunded_at,payment_status,created_at,updated_at)
    VALUES ('o','g','c','${buyer}','${seller}','merchant','self','shop_pickup','completed',500,0,0,500,
      '${now}','${now}','${now}','${now}','partially_refunded','${now}','${now}')`);
  expect.soft(deleteAccount(db, seller, now)).toBe(false);
  db.exec(`INSERT INTO dispute_cases (id,order_id,buyer_id,seller_id,opened_by_id,opened_by_role,reason,requested_remedy,
    details_ar,disputed_amount_agorot,status,response_due_at,created_at,updated_at)
    VALUES ('d','o','${buyer}','${seller}','${buyer}','buyer','other','refund','test',50,'appealed','${now}','${now}','${now}')`);
  expect(deleteAccount(db, buyer, later)).toBe(false);
  db.prepare("UPDATE dispute_cases SET status=?,refund_processing_status='pending_cash_refund'").run(status);
  expect(deleteAccount(db, buyer, later)).toBe(false);
  db.exec("UPDATE dispute_cases SET refund_processing_status='completed'");
  db.exec(`INSERT INTO order_reviews (id,order_id,reviewer_id,reviewee_id,reviewer_role,visibility,overall_rating,
    window_expires_at,created_at,updated_at) VALUES ('r','o','${seller}','${buyer}','seller','private',4,'${later}','${now}','${now}');
    INSERT INTO review_challenges (id,review_id,challenger_id,category,reason_ar,created_at)
      VALUES ('challenge','r','${buyer}','other','test','${now}')`);
  expect(deleteAccount(db, buyer, later)).toBe(false);
  db.exec("UPDATE review_challenges SET status='resolved'");
  expect(deleteAccount(db, buyer, later)).toBe(true);
  expect(db.prepare('SELECT status FROM dispute_cases').pluck().get()).toBe(status);
});

it('keeps accepted offers usable until their checkout deadline', async () => {
  const db = await fixture();
  db.exec(`INSERT INTO offers (id,listing_id,variant_id,buyer_id,seller_id,offered_price_agorot,turn,status,
    expires_at,accepted_checkout_expires_at,created_at,updated_at)
    SELECT 'a',listing_id,id,'${buyer}','${seller}',500,'buyer','accepted','${now}','${later}','${now}','${now}'
    FROM listing_variants WHERE listing_id='lst_seed_dress_merchant' LIMIT 1`);
  expect(deleteAccount(db, seller, now)).toBe(false);
  expect(deleteAccount(db, buyer, now)).toBe(false);
  expect(deleteAccount(db, buyer, later)).toBe(true);
});

it.each(['requested','confirmed_reserved','declined'])('handles %s inspection and fee ownership', async status => {
  const db = await fixture();
  db.prepare(`INSERT INTO inspection_requests (id,listing_id,variant_id,requester_id,seller_id,status,
    fulfillment_expires_at,created_at,updated_at)
    SELECT 'i',listing_id,id,?,?,?, ?,?,? FROM listing_variants WHERE listing_id='lst_seed_dress_merchant' LIMIT 1`)
    .run(buyer, seller, status, later, now, now);
  if (status === 'confirmed_reserved') expect(deleteAccount(db, seller, now)).toBe(false);
  if (status === 'declined') {
    db.exec("UPDATE inspection_requests SET fee_payer='requester'");
    expect(deleteAccount(db, buyer, later)).toBe(false);
  }
  expect(deleteAccount(db, seller, later)).toBe(true);
  expect(db.prepare('SELECT status FROM inspection_requests').pluck().get()).toBe(status === 'declined' ? status : 'expired');
});

it('protects donation handover and stock reservations for both parties', async () => {
  const db = await fixture();
  db.exec(`INSERT INTO donation_requests (id,listing_id,donor_id,requester_id,status,created_at,updated_at)
    VALUES ('gift','lst_seed_abaya_donation','${buyer}','${seller}','selected','${now}','${now}')`);
  for (const id of [buyer, seller]) expect(deleteAccount(db, id, now)).toBe(false);
  db.exec(`UPDATE donation_requests SET status='completed';
    INSERT INTO inventory_reservations (id,listing_id,variant_id,holder_user_id,kind,qty,status,expires_at,created_at,updated_at)
    SELECT 'res',listing_id,id,'${buyer}','checkout_hold',1,'active','${later}','${now}','${now}'
    FROM listing_variants WHERE listing_id='lst_seed_dress_merchant' LIMIT 1`);
  for (const id of [buyer, seller]) expect(deleteAccount(db, id, now)).toBe(false);
  expect(deleteAccount(db, seller, later)).toBe(true);
  expect(db.prepare('SELECT status FROM donation_requests').pluck().get()).toBe('completed');
});

it('keeps flagged and unverified accounts for manual review', async () => {
  const db = await fixture();
  db.prepare('UPDATE users SET is_flagged=1 WHERE id=?').run(seller);
  db.prepare('UPDATE users SET phone_verified=0 WHERE id=?').run(buyer);
  for (const id of [buyer, seller]) expect(deleteAccount(db, id, now)).toBe(false);
});
