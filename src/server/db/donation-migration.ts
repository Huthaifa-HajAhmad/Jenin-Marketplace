export const donationSql = `
CREATE TABLE IF NOT EXISTS donation_requests (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  donor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  fulfillment_method TEXT NOT NULL DEFAULT 'shop_pickup',
  delivery_fee_agorot INTEGER NOT NULL DEFAULT 0,
  delivery_area TEXT,
  delivery_landmark TEXT,
  delivery_phone TEXT,
  note_ar TEXT,
  donor_note_ar TEXT,
  handover_note_ar TEXT,
  reserved_at TEXT,
  completed_at TEXT,
  closed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_donation_requests_listing_status
  ON donation_requests(listing_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_donation_requests_requester
  ON donation_requests(requester_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_donation_requests_donor
  ON donation_requests(donor_id, status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_donation_requests_one_active_per_user
  ON donation_requests(listing_id, requester_id)
  WHERE status IN ('pending', 'selected');

CREATE UNIQUE INDEX IF NOT EXISTS idx_donation_requests_one_reserved_per_listing
  ON donation_requests(listing_id)
  WHERE status IN ('selected', 'completed');
`;
