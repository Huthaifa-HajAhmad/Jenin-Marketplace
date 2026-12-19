export const disputeSql = `
CREATE TABLE IF NOT EXISTS dispute_cases (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  buyer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  opened_by_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  opened_by_role TEXT NOT NULL,
  reason TEXT NOT NULL,
  requested_remedy TEXT NOT NULL,
  details_ar TEXT NOT NULL,
  evidence_json TEXT NOT NULL DEFAULT '[]',
  disputed_amount_agorot INTEGER NOT NULL,
  hold_id TEXT,
  status TEXT NOT NULL,
  response_due_at TEXT NOT NULL,
  responded_at TEXT,
  decided_remedy TEXT,
  decided_refund_agorot INTEGER,
  decision_summary_ar TEXT,
  decided_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  decided_at TEXT,
  refund_processing_status TEXT NOT NULL DEFAULT 'not_applicable',
  appeal_count INTEGER NOT NULL DEFAULT 0,
  appealed_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  appeal_reason_ar TEXT,
  appealed_at TEXT,
  appeal_decision_ar TEXT,
  appeal_decided_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  appeal_decided_at TEXT,
  hold_released_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_dispute_cases_order ON dispute_cases(order_id);
CREATE INDEX IF NOT EXISTS idx_dispute_cases_buyer ON dispute_cases(buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dispute_cases_seller ON dispute_cases(seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dispute_cases_status ON dispute_cases(status, created_at DESC);

CREATE TABLE IF NOT EXISTS dispute_responses (
  id TEXT PRIMARY KEY,
  dispute_id TEXT NOT NULL REFERENCES dispute_cases(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_role TEXT NOT NULL,
  kind TEXT NOT NULL,
  body_ar TEXT NOT NULL,
  evidence_json TEXT NOT NULL DEFAULT '[]',
  proposed_remedy TEXT,
  proposed_amount_agorot INTEGER,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_dispute_responses_dispute ON dispute_responses(dispute_id, created_at ASC);

CREATE TABLE IF NOT EXISTS buyer_reliability_events (
  id TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
  dispute_id TEXT REFERENCES dispute_cases(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  fault_source TEXT NOT NULL,
  counts_against_reliability INTEGER NOT NULL DEFAULT 0,
  notes_ar TEXT NOT NULL,
  recorded_by_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_buyer_reliability_buyer ON buyer_reliability_events(buyer_id, created_at DESC);
`;
