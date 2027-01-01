import type Database from 'better-sqlite3';
import { canonicalReceiptKey, detectPaymentChannel } from '../services/receipt-ref';
import { BASELINE_MIGRATIONS, ensureColumn, type SqliteMigration } from './baseline-migrations';
import { disputeSql } from './dispute-migration';
import { donationAlertSql } from './donation-alerts';
import { donationSql } from './donation-migration';
import { notificationSql } from './notification-migration';
import { NOTIFICATION_TRIGGERS_SQL } from './notification-triggers-sql';
import { notificationUpgradeSql } from './notification-upgrade';
import { reportSql } from './report-migration';
import { reviewSql } from './review-migration';
import { integrityGuardsSql } from './integrity-guards-sql';
import { orderNotificationSql, payoutNotificationSql } from './order-notification-sql';
import { orderDisputePathsSql } from './order-dispute-paths-sql';
import { wave3DisputeTriggerSql } from './wave3-migration-sql';
import { wave7NotificationTriggersSql } from './wave7-notification-triggers-sql';
import { performanceIndexesSql } from './performance-indexes-sql';
import { shopSql } from './shop-migration';

export type { SqliteMigration };

export const MIGRATIONS: readonly SqliteMigration[] = [
  ...BASELINE_MIGRATIONS,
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
  {
    version: 14,
    name: '014_rate_limits_and_push_subscriptions',
    apply(sqlite) {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS rate_limit_hits (
          bucket_key TEXT NOT NULL,
          hit_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_rate_limit_hits_bucket_time
          ON rate_limit_hits(bucket_key, hit_at);

        CREATE TABLE IF NOT EXISTS push_subscriptions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          endpoint TEXT NOT NULL UNIQUE,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          user_agent TEXT,
          created_at TEXT NOT NULL,
          last_used_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user
          ON push_subscriptions(user_id);
      `);
    },
  },
  {
    version: 15,
    name: '015_shop_and_delivery_details',
    apply(sqlite) {
      sqlite.exec(shopSql);
    },
  },
  {
    version: 16,
    name: '016_order_and_payout_notifications',
    apply(sqlite) {
      sqlite.exec(orderNotificationSql);
      sqlite.exec(payoutNotificationSql);
    },
  },
  {
    version: 17,
    name: '017_performance_indexes',
    apply(sqlite) {
      sqlite.exec(performanceIndexesSql);
    },
  },
  {
    version: 18,
    name: '018_order_and_money_guards',
    apply(sqlite) {
      sqlite.exec(integrityGuardsSql);
    },
  },
  {
    version: 19,
    name: '019_admin_passwords',
    apply(sqlite) {
      ensureColumn(sqlite, 'users', 'admin_password_hash', 'TEXT');
    },
  },
  {
    version: 20,
    name: '020_google_accounts',
    apply(sqlite) {
      sqlite.exec(`CREATE TABLE google_accounts (
        subject TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE
      )`);
    },
  },
  {
    version: 21,
    name: '021_pending_google_links',
    apply(sqlite) {
      sqlite.exec(`CREATE TABLE pending_google_links (
        token_hash TEXT PRIMARY KEY NOT NULL,
        subject TEXT NOT NULL,
        label TEXT,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`);
    },
  },
  {
    version: 22,
    name: '022_pending_google_signup_fields',
    apply(sqlite) {
      ensureColumn(sqlite, 'pending_google_links', 'suggested_name', 'TEXT');
      ensureColumn(sqlite, 'pending_google_links', 'mode', "TEXT NOT NULL DEFAULT 'link'");
    },
  },
  {
    version: 23,
    name: '023_orders_and_disputes_notification_paths',
    apply(sqlite) {
      sqlite.exec(orderDisputePathsSql);
    },
  },
  {
    version: 24,
    name: '024_wave3_seller_donations_payout_details',
    apply(sqlite) {
      ensureColumn(sqlite, 'users', 'merchant_decision_note', 'TEXT');
      ensureColumn(sqlite, 'users', 'bank_name', 'TEXT');
      ensureColumn(sqlite, 'users', 'bank_iban', 'TEXT');
      ensureColumn(sqlite, 'users', 'bank_holder_name', 'TEXT');
      ensureColumn(sqlite, 'donation_requests', 'delivery_landmark', 'TEXT');
      ensureColumn(sqlite, 'donation_requests', 'delivery_phone', 'TEXT');
      sqlite.exec(wave3DisputeTriggerSql);
    },
  },
  {
    version: 25,
    name: '025_app_settings',
    apply(sqlite) {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS app_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          invite_only INTEGER CHECK (invite_only IN (0, 1)),
          parcel_delivery_fee_agorot INTEGER CHECK (parcel_delivery_fee_agorot IS NULL OR (parcel_delivery_fee_agorot >= 0 AND parcel_delivery_fee_agorot <= 100000)),
          updated_by_id TEXT REFERENCES users(id),
          updated_at TEXT
        );
      `);
      ensureColumn(sqlite, 'app_settings', 'parcel_delivery_fee_agorot', 'INTEGER');
      ensureColumn(sqlite, 'checkout_sessions', 'quoted_delivery_fee_agorot', 'INTEGER');
      ensureColumn(sqlite, 'orders', 'seller_pickup_phone', 'TEXT');
      sqlite.exec(wave7NotificationTriggersSql);
    },
  },
  {
    version: 26,
    name: '026_checkout_fee_lock_and_refund_triggers',
    apply(sqlite) {
      ensureColumn(sqlite, 'app_settings', 'parcel_delivery_fee_agorot', 'INTEGER');
      ensureColumn(sqlite, 'checkout_sessions', 'quoted_delivery_fee_agorot', 'INTEGER');
      ensureColumn(sqlite, 'orders', 'seller_pickup_phone', 'TEXT');
      sqlite.exec(wave7NotificationTriggersSql);
    },
  },
  {
    version: 27,
    name: '027_storefront_theme',
    apply(sqlite) {
      ensureColumn(
        sqlite,
        'app_settings',
        'theme',
        "TEXT CHECK (theme IN ('olive', 'burgundy', 'indigo', 'mocha', 'obsidian'))",
      );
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
