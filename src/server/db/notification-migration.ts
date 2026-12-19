import { NOTIFICATION_TRIGGERS_SQL } from './notification-triggers-sql';

const NOTIFICATION_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS favorites (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  last_seen_price_agorot INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, listing_id)
);

CREATE INDEX IF NOT EXISTS idx_favorites_listing ON favorites(listing_id);
CREATE INDEX IF NOT EXISTS idx_favorites_user_created ON favorites(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS saved_searches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label_ar TEXT NOT NULL,
  query_text TEXT,
  category TEXT,
  seller_channel TEXT,
  condition TEXT,
  area TEXT,
  size_label TEXT,
  min_price_agorot INTEGER,
  max_price_agorot INTEGER,
  inspected_only INTEGER NOT NULL DEFAULT 0,
  negotiable_only INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_checked_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_saved_searches_user ON saved_searches(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_saved_searches_active ON saved_searches(is_active, user_id);

CREATE TABLE IF NOT EXISTS saved_search_matches (
  id TEXT PRIMARY KEY,
  saved_search_id TEXT NOT NULL REFERENCES saved_searches(id) ON DELETE CASCADE,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  matched_at TEXT NOT NULL,
  UNIQUE(saved_search_id, listing_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_search_matches_search ON saved_search_matches(saved_search_id, matched_at DESC);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  orders_enabled INTEGER NOT NULL DEFAULT 1,
  messages_enabled INTEGER NOT NULL DEFAULT 1,
  payouts_enabled INTEGER NOT NULL DEFAULT 1,
  disputes_enabled INTEGER NOT NULL DEFAULT 1,
  discovery_enabled INTEGER NOT NULL DEFAULT 1,
  donations_enabled INTEGER NOT NULL DEFAULT 1,
  security_enabled INTEGER NOT NULL DEFAULT 1,
  quiet_hours_enabled INTEGER NOT NULL DEFAULT 0,
  quiet_start_minutes INTEGER NOT NULL DEFAULT 1320,
  quiet_end_minutes INTEGER NOT NULL DEFAULT 420,
  lock_screen_private_mode INTEGER NOT NULL DEFAULT 1,
  digest_mode TEXT NOT NULL DEFAULT 'instant',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_events (
  id TEXT PRIMARY KEY,
  recipient_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  dedupe_key TEXT UNIQUE,
  title_ar TEXT NOT NULL,
  body_ar TEXT NOT NULL,
  lock_screen_title_ar TEXT NOT NULL,
  lock_screen_body_ar TEXT NOT NULL,
  action_path TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  delivery_status TEXT NOT NULL DEFAULT 'queued',
  deliver_after_at TEXT,
  delivered_at TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notif_recipient_created
  ON notification_events(recipient_user_id, delivery_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notif_queue_status
  ON notification_events(delivery_status, deliver_after_at, created_at ASC);
`;

export const notificationSql = `${NOTIFICATION_TABLES_SQL}\n${NOTIFICATION_TRIGGERS_SQL}`;
