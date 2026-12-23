import { notificationUpgradeSql } from './notification-upgrade';
import { notificationSql } from './notification-migration';
import { NOTIFICATION_TRIGGERS_SQL } from './notification-triggers-sql';
import { donationAlertSql } from './donation-alerts';
import { donationSql } from './donation-migration';
import { reportSql } from './report-migration';
import { disputeSql } from './dispute-migration';
import { reviewSql } from './review-migration';
import type Database from 'better-sqlite3';
import { canonicalReceiptKey, detectPaymentChannel } from '../services/receipt-ref';

export interface SqliteMigration {
  version: number;
  name: string;
  apply: (sqlite: Database.Database) => void;
}

const BASELINE_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  phone_e164 TEXT NOT NULL UNIQUE,
  phone_verified INTEGER NOT NULL DEFAULT 0,
  is_adult_confirmed INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL DEFAULT 'user',
  alias_name TEXT NOT NULL,
  real_name TEXT,
  area TEXT NOT NULL DEFAULT 'جنين',
  is_approved_merchant INTEGER NOT NULL DEFAULT 0,
  merchant_application_status TEXT NOT NULL DEFAULT 'none',
  shop_name TEXT,
  merchant_proof_note TEXT,
  is_flagged INTEGER NOT NULL DEFAULT 0,
  completed_sales_count INTEGER NOT NULL DEFAULT 0,
  payout_method TEXT NOT NULL DEFAULT 'cash_shop',
  bank_transfer_fee_agorot INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS otp_challenges (
  id TEXT PRIMARY KEY,
  phone_e164 TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  dev_plain_code TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_channel TEXT NOT NULL,
  editor_mode TEXT NOT NULL DEFAULT 'simple',
  listing_type TEXT NOT NULL,
  service_mode TEXT NOT NULL,
  category TEXT NOT NULL,
  title_ar TEXT NOT NULL,
  description_ar TEXT NOT NULL,
  brand TEXT,
  color_ar TEXT NOT NULL,
  size_label TEXT NOT NULL,
  size_type TEXT NOT NULL,
  condition TEXT NOT NULL,
  is_sealed INTEGER NOT NULL DEFAULT 0,
  no_known_defects INTEGER NOT NULL DEFAULT 1,
  defects_json TEXT NOT NULL DEFAULT '[]',
  defect_details TEXT,
  measurements_json TEXT NOT NULL DEFAULT '{}',
  price_agorot INTEGER NOT NULL,
  regular_price_agorot INTEGER,
  discount_pct REAL,
  estimated_value_agorot INTEGER,
  private_min_price_agorot INTEGER,
  fee_rate_bps INTEGER NOT NULL,
  expected_fee_agorot INTEGER NOT NULL,
  expected_proceeds_agorot INTEGER NOT NULL,
  is_negotiable INTEGER NOT NULL DEFAULT 0,
  fulfillment_options_json TEXT NOT NULL DEFAULT '["shop_pickup"]',
  area TEXT NOT NULL,
  moderation_status TEXT NOT NULL,
  moderation_note TEXT,
  is_inspected INTEGER NOT NULL DEFAULT 0,
  has_catalog_photo INTEGER NOT NULL DEFAULT 0,
  normalized_text TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_listings_status_created ON listings(moderation_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_listings_seller ON listings(seller_id, seller_channel);
CREATE INDEX IF NOT EXISTS idx_listings_category ON listings(category);

CREATE TABLE IF NOT EXISTS listing_variants (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  size_label TEXT NOT NULL,
  color_ar TEXT NOT NULL,
  physical_stock INTEGER NOT NULL DEFAULT 1,
  variant_price_agorot INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS listing_photos (
  id TEXT PRIMARY KEY,
  uploader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id TEXT REFERENCES listings(id) ON DELETE CASCADE,
  display_key TEXT NOT NULL,
  thumb_key TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS moderation_logs (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  reviewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  decision TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS listing_reports (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  resolution_note TEXT,
  resolved_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE VIRTUAL TABLE IF NOT EXISTS listings_fts USING fts5(
  listing_id UNINDEXED,
  normalized_text
);

CREATE TABLE IF NOT EXISTS inventory_reservations (
  id TEXT PRIMARY KEY,
  variant_id TEXT NOT NULL REFERENCES listing_variants(id) ON DELETE CASCADE,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  holder_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  qty INTEGER NOT NULL,
  status TEXT NOT NULL,
  inspection_id TEXT,
  checkout_session_id TEXT,
  order_id TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_res_variant_status_exp ON inventory_reservations(variant_id, status, expires_at);

CREATE TABLE IF NOT EXISTS inspection_requests (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL REFERENCES listing_variants(id) ON DELETE CASCADE,
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  fee_agorot INTEGER NOT NULL DEFAULT 500,
  finding TEXT,
  report_notes TEXT,
  fee_payer TEXT,
  seller_confirmed_at TEXT,
  report_received_at TEXT,
  decision_expires_at TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS threads (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  buyer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(listing_id, buyer_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  body_ar TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS blocked_message_attempts (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  matched_category TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS offers (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL REFERENCES listing_variants(id) ON DELETE CASCADE,
  buyer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  offered_price_agorot INTEGER NOT NULL,
  counter_price_agorot INTEGER,
  agreed_price_agorot INTEGER,
  turn TEXT NOT NULL,
  status TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  accepted_checkout_expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cart_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL REFERENCES listing_variants(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL DEFAULT 1,
  offer_id TEXT REFERENCES offers(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, variant_id)
);

CREATE TABLE IF NOT EXISTS checkout_sessions (
  id TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fulfillment_method TEXT NOT NULL,
  status TEXT NOT NULL,
  items_snapshot_json TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  checkout_group_id TEXT NOT NULL,
  checkout_session_id TEXT NOT NULL REFERENCES checkout_sessions(id) ON DELETE CASCADE,
  buyer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_channel TEXT NOT NULL,
  service_mode TEXT NOT NULL,
  fulfillment_method TEXT NOT NULL,
  status TEXT NOT NULL,
  subtotal_agorot INTEGER NOT NULL,
  delivery_fee_agorot INTEGER NOT NULL DEFAULT 0,
  commission_rate_bps INTEGER NOT NULL,
  commission_agorot INTEGER NOT NULL,
  seller_proceeds_agorot INTEGER NOT NULL,
  confirm_by_at TEXT NOT NULL,
  ready_by_at TEXT NOT NULL,
  confirmed_at TEXT,
  cancelled_at TEXT,
  cancel_reason TEXT,
  custody_status TEXT NOT NULL DEFAULT 'with_seller',
  arrived_at_hub_at TEXT,
  handed_over_at TEXT,
  is_disputed INTEGER NOT NULL DEFAULT 0,
  dispute_reason TEXT,
  refunded_at TEXT,
  inbound_cost_agorot INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL REFERENCES listing_variants(id) ON DELETE CASCADE,
  title_ar_snapshot TEXT NOT NULL,
  size_label TEXT NOT NULL,
  color_ar TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price_agorot INTEGER NOT NULL,
  line_total_agorot INTEGER NOT NULL,
  offer_id TEXT REFERENCES offers(id) ON DELETE SET NULL,
  inspection_id TEXT REFERENCES inspection_requests(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS consolidation_groups (
  checkout_group_id TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fulfillment_method TEXT NOT NULL,
  status TEXT NOT NULL,
  consolidation_started_at TEXT,
  consolidation_expires_at TEXT,
  collection_started_at TEXT,
  collection_expires_at TEXT,
  reminders_sent_json TEXT NOT NULL DEFAULT '[]',
  extra_shipping_consent_agorot INTEGER NOT NULL DEFAULT 0,
  buyer_delay_choice TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cash_collection_events (
  id TEXT PRIMARY KEY,
  order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
  settlement_id TEXT,
  event_type TEXT NOT NULL,
  custodian TEXT NOT NULL,
  receipt_ref TEXT NOT NULL,
  expected_agorot INTEGER NOT NULL,
  actual_agorot INTEGER NOT NULL,
  delivery_fee_agorot INTEGER NOT NULL DEFAULT 0,
  variance_agorot INTEGER NOT NULL DEFAULT 0,
  recorded_by_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
  inspection_id TEXT REFERENCES inspection_requests(id) ON DELETE CASCADE,
  settlement_id TEXT,
  entry_type TEXT NOT NULL,
  amount_agorot INTEGER NOT NULL,
  eligible_at TEXT NOT NULL,
  policy_snapshot_json TEXT NOT NULL,
  description_ar TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ledger_seller_elig ON ledger_entries(seller_id, eligible_at, settlement_id);

CREATE TABLE IF NOT EXISTS weekly_settlements (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cutoff_at TEXT NOT NULL,
  payout_method TEXT NOT NULL,
  gross_agorot INTEGER NOT NULL,
  refunds_agorot INTEGER NOT NULL,
  commission_net_agorot INTEGER NOT NULL,
  inspection_deductions_agorot INTEGER NOT NULL,
  inbound_deductions_agorot INTEGER NOT NULL,
  pending_eligibility_agorot INTEGER NOT NULL,
  disputed_held_agorot INTEGER NOT NULL,
  payable_agorot INTEGER NOT NULL,
  transfer_fee_agorot INTEGER NOT NULL DEFAULT 0,
  net_disbursed_agorot INTEGER NOT NULL,
  reconciliation_diff_agorot INTEGER NOT NULL,
  status TEXT NOT NULL,
  payout_receipt_ref TEXT,
  paid_at TEXT,
  created_at TEXT NOT NULL
);
`;

function ensureColumn(
  sqlite: Database.Database,
  table: string,
  column: string,
  alterDdl: string,
): void {
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${alterDdl}`);
  }
}

export const MIGRATIONS: readonly SqliteMigration[] = [
  {
    version: 1,
    name: '001_dv01_to_dv03_baseline',
    apply(sqlite) {
      sqlite.exec(BASELINE_SQL);
      ensureColumn(sqlite, 'users', 'payout_method', "TEXT NOT NULL DEFAULT 'cash_shop'");
      ensureColumn(sqlite, 'users', 'bank_transfer_fee_agorot', 'INTEGER NOT NULL DEFAULT 0');
      ensureColumn(sqlite, 'orders', 'custody_status', "TEXT NOT NULL DEFAULT 'with_seller'");
      ensureColumn(sqlite, 'orders', 'arrived_at_hub_at', 'TEXT');
      ensureColumn(sqlite, 'orders', 'handed_over_at', 'TEXT');
      ensureColumn(sqlite, 'orders', 'is_disputed', 'INTEGER NOT NULL DEFAULT 0');
      ensureColumn(sqlite, 'orders', 'dispute_reason', 'TEXT');
      ensureColumn(sqlite, 'orders', 'refunded_at', 'TEXT');
      ensureColumn(sqlite, 'orders', 'inbound_cost_agorot', 'INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    version: 2,
    name: '002_dv03_hardening_seams',
    apply(sqlite) {
      ensureColumn(sqlite, 'listings', 'archive_reason', 'TEXT');
      ensureColumn(sqlite, 'listings', 'managed_intake_at', 'TEXT');
      ensureColumn(sqlite, 'listing_variants', 'is_inspected', 'INTEGER NOT NULL DEFAULT 0');

      ensureColumn(sqlite, 'inspection_requests', 'fulfillment_expires_at', 'TEXT');
      ensureColumn(
        sqlite,
        'inspection_requests',
        'fee_collection_status',
        "TEXT NOT NULL DEFAULT 'pending'",
      );
      ensureColumn(sqlite, 'inspection_requests', 'fee_receipt_ref', 'TEXT');

      ensureColumn(sqlite, 'offers', 'max_quantity', 'INTEGER NOT NULL DEFAULT 1');
      ensureColumn(sqlite, 'offers', 'consumed_by_order_id', 'TEXT');
      ensureColumn(sqlite, 'offers', 'consumed_at', 'TEXT');

      ensureColumn(sqlite, 'orders', 'payment_status', "TEXT NOT NULL DEFAULT 'outstanding'");
      ensureColumn(sqlite, 'orders', 'quoted_delivery_fee_agorot', 'INTEGER NOT NULL DEFAULT 0');
      ensureColumn(sqlite, 'orders', 'shipping_consent_at', 'TEXT');
      ensureColumn(
        sqlite,
        'orders',
        'return_policy_code',
        "TEXT NOT NULL DEFAULT 'individual_discretion'",
      );
      ensureColumn(sqlite, 'orders', 'return_window_hours', 'INTEGER NOT NULL DEFAULT 24');
      ensureColumn(sqlite, 'orders', 'confirmed_late', 'INTEGER NOT NULL DEFAULT 0');
      ensureColumn(sqlite, 'orders', 'cancellation_type', 'TEXT');

      ensureColumn(sqlite, 'order_items', 'seller_channel', "TEXT NOT NULL DEFAULT 'personal'");
      ensureColumn(sqlite, 'order_items', 'service_mode', "TEXT NOT NULL DEFAULT 'self'");
      ensureColumn(
        sqlite,
        'order_items',
        'description_ar_snapshot',
        "TEXT NOT NULL DEFAULT ''",
      );
      ensureColumn(sqlite, 'order_items', 'photo_url_snapshot', 'TEXT');
      ensureColumn(sqlite, 'order_items', 'commission_rate_bps', 'INTEGER NOT NULL DEFAULT 500');
      ensureColumn(sqlite, 'order_items', 'commission_agorot', 'INTEGER NOT NULL DEFAULT 0');
      ensureColumn(
        sqlite,
        'order_items',
        'return_policy_code',
        "TEXT NOT NULL DEFAULT 'individual_discretion'",
      );
      ensureColumn(sqlite, 'order_items', 'return_window_hours', 'INTEGER NOT NULL DEFAULT 24');

      ensureColumn(sqlite, 'consolidation_groups', 'approved_extra_shipping_at', 'TEXT');
      ensureColumn(
        sqlite,
        'consolidation_groups',
        'dispatched_order_ids_json',
        "TEXT NOT NULL DEFAULT '[]'",
      );
      ensureColumn(
        sqlite,
        'consolidation_groups',
        'reminder_records_json',
        "TEXT NOT NULL DEFAULT '[]'",
      );

      ensureColumn(sqlite, 'cash_collection_events', 'inspection_id', 'TEXT');
      ensureColumn(sqlite, 'cash_collection_events', 'operation_id', 'TEXT');
      ensureColumn(sqlite, 'weekly_settlements', 'invalidation_reason', 'TEXT');

      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS financial_operations (
          id TEXT PRIMARY KEY,
          idempotency_key TEXT NOT NULL UNIQUE,
          operation_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          status TEXT NOT NULL,
          amount_agorot INTEGER NOT NULL,
          provider_ref TEXT,
          result_json TEXT,
          error_text TEXT,
          created_at TEXT NOT NULL,
          completed_at TEXT
        );

        CREATE TABLE IF NOT EXISTS settlement_allocations (
          id TEXT PRIMARY KEY,
          settlement_id TEXT NOT NULL REFERENCES weekly_settlements(id) ON DELETE CASCADE,
          ledger_entry_id TEXT NOT NULL REFERENCES ledger_entries(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL,
          voided_at TEXT
        );

        CREATE TABLE IF NOT EXISTS refund_allocations (
          id TEXT PRIMARY KEY,
          order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
          order_item_id TEXT NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
          operation_id TEXT REFERENCES financial_operations(id) ON DELETE SET NULL,
          refunded_qty INTEGER NOT NULL,
          principal_agorot INTEGER NOT NULL,
          delivery_refund_agorot INTEGER NOT NULL DEFAULT 0,
          commission_reversed_agorot INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS dispute_holds (
          id TEXT PRIMARY KEY,
          order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
          seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          opened_by_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          amount_agorot INTEGER NOT NULL,
          reason TEXT NOT NULL,
          status TEXT NOT NULL,
          opened_at TEXT NOT NULL,
          released_at TEXT
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_events_receipt_ref
          ON cash_collection_events(receipt_ref);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_stl_alloc_active_entry
          ON settlement_allocations(ledger_entry_id) WHERE status = 'active';
      `);

      // Safe backfills for pre-existing local databases
      sqlite.exec(`
        UPDATE listings
        SET managed_intake_at = COALESCE(managed_intake_at, updated_at)
        WHERE service_mode = 'managed' AND moderation_status = 'active';

        UPDATE listing_variants
        SET is_inspected = 1
        WHERE listing_id IN (
          SELECT l.id
          FROM listings l
          WHERE l.is_inspected = 1
            AND (
              l.service_mode = 'managed'
              OR (SELECT COUNT(*) FROM listing_variants v2 WHERE v2.listing_id = l.id) = 1
            )
        );

        UPDATE orders
        SET payment_status = 'collected',
            quoted_delivery_fee_agorot = delivery_fee_agorot,
            shipping_consent_at = COALESCE(shipping_consent_at, created_at)
        WHERE status = 'completed' AND custody_status = 'handed_over' AND payment_status = 'outstanding';

        UPDATE orders
        SET status = 'completed',
            payment_status = 'refunded',
            quoted_delivery_fee_agorot = delivery_fee_agorot
        WHERE custody_status = 'refunded';

        INSERT OR IGNORE INTO settlement_allocations (id, settlement_id, ledger_entry_id, status, created_at)
        SELECT 'sta_' || id, settlement_id, id, 'active', created_at
        FROM ledger_entries
        WHERE settlement_id IS NOT NULL AND entry_type != 'payout_disbursed';
      `);
    },
  },
  {
    version: 3,
    name: 'disputes_and_reviews',
    apply(sqlite) {
      sqlite.exec(disputeSql);
      sqlite.exec(reviewSql);
    },
  },
  {
    version: 4,
    name: 'private_donations_and_owner_hours',
    apply(sqlite) {
      sqlite.exec(donationSql);
      sqlite.exec(reportSql);
    },
  },
  {
    version: 5,
    name: 'favorites_searches_and_notifications',
    apply(sqlite) {
      sqlite.exec(notificationSql);
      sqlite.exec(donationAlertSql);
    },
  },
  {
    version: 6,
    name: 'seller_order_updates_and_payout_timestamps',
    apply(sqlite) {
      sqlite.exec(notificationUpgradeSql);
    },
  },
  {
    version: 7,
    name: 'payment_review_history',
    apply(sqlite) {
      sqlite.exec(`
        CREATE TABLE payment_reviews (
          id TEXT PRIMARY KEY, operation_id TEXT NOT NULL REFERENCES financial_operations(id),
          actor_id TEXT NOT NULL REFERENCES users(id), outcome TEXT NOT NULL,
          evidence TEXT NOT NULL, reason TEXT NOT NULL, receipt TEXT, amount_agorot INTEGER NOT NULL,
          original_json TEXT NOT NULL, created_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX payment_review_final ON payment_reviews(operation_id) WHERE outcome != 'unknown';
        CREATE TRIGGER payment_review_no_update BEFORE UPDATE ON payment_reviews
          BEGIN SELECT RAISE(ABORT, 'immutable review'); END;
        CREATE TRIGGER payment_review_no_delete BEFORE DELETE ON payment_reviews
          BEGIN SELECT RAISE(ABORT, 'immutable review'); END;
      `);
    },
  },
  {
    version: 8,
    name: 'catalog_listing_lookups',
    apply(sqlite) {
      sqlite.exec(`
        CREATE INDEX idx_variants_listing ON listing_variants(listing_id);
        CREATE INDEX idx_photos_listing ON listing_photos(listing_id);
      `);
    },
  },
  {
    version: 9,
    name: 'pilot_invitations',
    apply(sqlite) {
      sqlite.exec(`CREATE TABLE pilot_invitations (
        id TEXT PRIMARY KEY,
        token_hash TEXT UNIQUE,
        user_id TEXT UNIQUE REFERENCES users(id) ON DELETE CASCADE
      )`);
    },
  },
  {
    version: 10,
    name: 'invitation_phone_challenges',
    apply(sqlite) {
      sqlite.exec(`ALTER TABLE otp_challenges ADD COLUMN invitation_id TEXT
        REFERENCES pilot_invitations(id) ON DELETE CASCADE;
        ALTER TABLE otp_challenges ADD COLUMN staff_confirmed INTEGER`);
    },
  },
  {
    version: 11,
    name: 'phone_audit_and_receipt_keys',
    apply(sqlite) {
      sqlite.exec(`
        CREATE TABLE phone_confirmation_audit (
          id TEXT PRIMARY KEY,
          challenge_id TEXT NOT NULL,
          phone_e164 TEXT NOT NULL,
          staff_actor TEXT NOT NULL,
          evidence_note TEXT,
          confirmed_at TEXT NOT NULL
        );
        CREATE INDEX idx_phone_confirmation_audit_phone ON phone_confirmation_audit(phone_e164, confirmed_at);
        ALTER TABLE financial_operations ADD COLUMN receipt_key TEXT;
        CREATE INDEX idx_financial_ops_receipt_key ON financial_operations(receipt_key);
        ALTER TABLE cash_collection_events ADD COLUMN receipt_key TEXT;
        ALTER TABLE cash_collection_events ADD COLUMN payment_channel TEXT;
        CREATE INDEX idx_cash_events_receipt_key ON cash_collection_events(receipt_key);
      `);
      const finRows = sqlite.prepare('SELECT id, provider_ref FROM financial_operations WHERE provider_ref IS NOT NULL').all() as Array<{ id: string; provider_ref: string }>;
      const updateFin = sqlite.prepare('UPDATE financial_operations SET receipt_key = ? WHERE id = ?');
      for (const row of finRows) {
        updateFin.run(canonicalReceiptKey(row.provider_ref), row.id);
      }
      const cashRows = sqlite.prepare('SELECT id, receipt_ref FROM cash_collection_events WHERE receipt_ref IS NOT NULL').all() as Array<{ id: string; receipt_ref: string }>;
      const updateCash = sqlite.prepare('UPDATE cash_collection_events SET receipt_key = ?, payment_channel = ? WHERE id = ?');
      for (const row of cashRows) {
        updateCash.run(canonicalReceiptKey(row.receipt_ref), detectPaymentChannel(row.receipt_ref), row.id);
      }
    },
  },
  {
    version: 12,
    name: '012_beta_invitations_and_triggers',
    apply(sqlite) {
      ensureColumn(sqlite, 'pilot_invitations', 'note', 'TEXT');
      ensureColumn(sqlite, 'pilot_invitations', 'created_at', 'TEXT');
      ensureColumn(sqlite, 'pilot_invitations', 'expires_at', 'TEXT');
      ensureColumn(sqlite, 'pilot_invitations', 'used_at', 'TEXT');
      ensureColumn(sqlite, 'pilot_invitations', 'revoked_at', 'TEXT');

      sqlite.exec(`
        UPDATE pilot_invitations
        SET created_at = COALESCE(created_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        WHERE created_at IS NULL;

        UPDATE pilot_invitations
        SET used_at = COALESCE(used_at, created_at)
        WHERE user_id IS NOT NULL AND used_at IS NULL;

        UPDATE pilot_invitations
        SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days')
        WHERE user_id IS NULL AND token_hash IS NOT NULL AND expires_at IS NULL AND revoked_at IS NULL;

        DROP TRIGGER IF EXISTS trg_notif_order_status_updated;
        DROP TRIGGER IF EXISTS trg_notif_message_created;
        DROP TRIGGER IF EXISTS trg_notif_dispute_opened;
        DROP TRIGGER IF EXISTS trg_notif_dispute_updated;
        DROP TRIGGER IF EXISTS trg_notif_favorite_price_drop;
        DROP TRIGGER IF EXISTS notify_donor_of_request;
        DROP TRIGGER IF EXISTS notify_donation_status;
      `);

      sqlite.exec(NOTIFICATION_TRIGGERS_SQL);
      sqlite.exec(donationAlertSql);
    },
  },
  {
    version: 13,
    name: '013_photo_key_indexes',
    apply(sqlite) {
      sqlite.exec(`
        CREATE INDEX IF NOT EXISTS idx_photos_display_key ON listing_photos(display_key);
        CREATE INDEX IF NOT EXISTS idx_photos_thumb_key ON listing_photos(thumb_key);
      `);
    },
  },
];

export function runMigrations(sqlite: Database.Database): number[] {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const existing = new Set<number>(
    (sqlite.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
      (r) => r.version,
    ),
  );

  const newlyApplied: number[] = [];
  for (const migration of MIGRATIONS) {
    if (existing.has(migration.version)) continue;
    const applyTx = sqlite.transaction(() => {
      migration.apply(sqlite);
      sqlite
        .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(migration.version, migration.name, new Date().toISOString());
    });
    applyTx.immediate();
    newlyApplied.push(migration.version);
  }

  return newlyApplied;
}
