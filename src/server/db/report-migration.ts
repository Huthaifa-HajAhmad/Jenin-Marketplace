export const reportSql = `
CREATE TABLE IF NOT EXISTS owner_hours_entries (
  id TEXT PRIMARY KEY,
  work_date TEXT NOT NULL,
  category TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL,
  is_volunteer_dev INTEGER NOT NULL DEFAULT 0,
  expense_agorot INTEGER NOT NULL DEFAULT 0,
  notes_ar TEXT,
  recorded_by_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_owner_hours_work_date
  ON owner_hours_entries(work_date DESC, created_at DESC);
`;
