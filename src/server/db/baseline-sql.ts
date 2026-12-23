export const BASELINE_SQL = `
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
