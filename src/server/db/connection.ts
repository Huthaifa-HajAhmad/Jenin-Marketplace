import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { matchesArabicTown, normalizeArabicSearch } from '../../shared/arabic/normalize';
import { runMigrations } from './migrations';
import * as schema from './schema';

export type AppDb = BetterSQLite3Database<typeof schema>;

export interface DatabaseBundle {
  sqlite: Database.Database;
  db: AppDb;
}

/** Makes the Arabic text rules callable from SQL queries. */
function registerArabicTextFunctions(sqlite: Database.Database): void {
  sqlite.function('town_matches', { deterministic: true }, (listingTown: unknown, filterTown: unknown) => {
    return matchesArabicTown(String(listingTown ?? ''), String(filterTown ?? '')) ? 1 : 0;
  });
  sqlite.function('normalize_arabic', { deterministic: true }, (text: unknown) => normalizeArabicSearch(String(text ?? '')));
}

export function openDatabase(dbPath: string): DatabaseBundle {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  registerArabicTextFunctions(sqlite);
  runMigrations(sqlite);

  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}

export function syncListingFts(sqlite: Database.Database, listingId: string, normalizedText: string): void {
  sqlite.prepare('DELETE FROM listings_fts WHERE listing_id = ?').run(listingId);
  sqlite.prepare('INSERT INTO listings_fts (listing_id, normalized_text) VALUES (?, ?)').run(listingId, normalizedText);
}
