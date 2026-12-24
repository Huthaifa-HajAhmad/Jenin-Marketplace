export const shopSql = `
  CREATE TABLE shop_details (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL,
    address TEXT NOT NULL,
    hours TEXT NOT NULL,
    phone TEXT,
    whatsapp TEXT,
    map_url TEXT,
    updated_by_id TEXT NOT NULL REFERENCES users(id),
    updated_at TEXT NOT NULL
  );
  CREATE TABLE delivery_details (
    checkout_session_id TEXT PRIMARY KEY REFERENCES checkout_sessions(id) ON DELETE CASCADE,
    town TEXT NOT NULL,
    landmark TEXT NOT NULL,
    phone TEXT,
    created_at TEXT NOT NULL
  );
`;
