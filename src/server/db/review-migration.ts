export const reviewSql = `
CREATE TABLE IF NOT EXISTS order_reviews (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  reviewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewer_role TEXT NOT NULL,
  visibility TEXT NOT NULL,
  overall_rating INTEGER NOT NULL,
  accuracy_rating INTEGER,
  condition_rating INTEGER,
  communication_rating INTEGER,
  preparation_rating INTEGER,
  comment_ar TEXT,
  buyer_reliability_tag TEXT,
  subjective_note_ar TEXT,
  counts_against_reliability INTEGER NOT NULL DEFAULT 0,
  window_expires_at TEXT NOT NULL,
  revealed_at TEXT,
  moderation_status TEXT NOT NULL DEFAULT 'published',
  moderation_note_ar TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(order_id, reviewer_role)
);

CREATE INDEX IF NOT EXISTS idx_order_reviews_order ON order_reviews(order_id);
CREATE INDEX IF NOT EXISTS idx_order_reviews_reviewee_vis ON order_reviews(reviewee_id, visibility, moderation_status);

CREATE TABLE IF NOT EXISTS review_replies (
  id TEXT PRIMARY KEY,
  review_id TEXT NOT NULL UNIQUE REFERENCES order_reviews(id) ON DELETE CASCADE,
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body_ar TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS review_challenges (
  id TEXT PRIMARY KEY,
  review_id TEXT NOT NULL UNIQUE REFERENCES order_reviews(id) ON DELETE CASCADE,
  challenger_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  reason_ar TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  resolution_decision TEXT,
  resolution_note_ar TEXT,
  resolved_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_review_challenges_status ON review_challenges(status, created_at DESC);
`;
