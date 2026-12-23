import type Database from 'better-sqlite3';
import { BASELINE_SQL } from './baseline-sql';

export interface SqliteMigration {
  version: number;
  name: string;
  apply: (sqlite: Database.Database) => void;
}

export function ensureColumn(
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

export const BASELINE_MIGRATIONS: readonly SqliteMigration[] = [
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
];
