import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { runMigrations } from './migrations';
import * as schema from './schema';

export type AppDb = BetterSQLite3Database<typeof schema>;

export interface DatabaseBundle {
  sqlite: Database.Database;
  db: AppDb;
}

export function openDatabase(dbPath: string): DatabaseBundle {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  runMigrations(sqlite);

  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}

export function syncListingFts(sqlite: Database.Database, listingId: string, normalizedText: string): void {
  sqlite.prepare('DELETE FROM listings_fts WHERE listing_id = ?').run(listingId);
  sqlite.prepare('INSERT INTO listings_fts (listing_id, normalized_text) VALUES (?, ?)').run(listingId, normalizedText);
}
