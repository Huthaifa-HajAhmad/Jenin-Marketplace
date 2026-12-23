import type Database from 'better-sqlite3';
import { normalizeArabicSearch, normalizeDigits } from '../../shared/arabic/normalize';
import { maskPhoneE164 } from '../adapters/phone-verification';

export interface AdminBuyerSearchRow {
  id: string;
  aliasName: string;
  area: string;
  phoneMasked: string;
}

const DEFAULT_LIMIT = 15;
const MAX_LIMIT = 20;

/**
 * The digits to look for in stored numbers (+970599...), or null when the text is not part of one.
 * Only the 0 of 059... and the 00 of 00970... are dropped, because stored numbers do not have them.
 */
function phoneFragment(rawQuery: string): string | null {
  const compact = normalizeDigits(rawQuery).replace(/[\s()-]+/g, '');
  return /^\+?\d{2,}$/.test(compact) ? compact.replace(/^(0(?=5)|00(?=97))/, '') : null;
}

/** Finds active accounts by display name or phone fragment without exposing full phone numbers. */
export function searchBuyersForAdmin(
  sqlite: Database.Database,
  rawQuery: string,
  requestedLimit = DEFAULT_LIMIT,
): AdminBuyerSearchRow[] {
  if (rawQuery.trim().length < 2) return [];

  const limit = Math.max(1, Math.min(MAX_LIMIT, Math.floor(requestedLimit)));
  // Empty when the text holds only symbols; NULL then matches no name.
  const name = normalizeArabicSearch(rawQuery) || null;

  // instr() looks for plain text, so % and _ have no special meaning. It returns NULL (no match) for NULL.
  const rows = sqlite
    .prepare<
      [string | null, string | null, number],
      { id: string; alias_name: string; area: string; phone_e164: string }
    >(
      `SELECT id, alias_name, area, phone_e164
       FROM users
       WHERE phone_e164 NOT LIKE 'deleted-%'
         AND (instr(normalize_arabic(alias_name), ?) > 0 OR instr(phone_e164, ?) > 0)
       ORDER BY alias_name ASC, id ASC
       LIMIT ?`,
    )
    .all(name, phoneFragment(rawQuery), limit);

  return rows.map((row) => ({
    id: row.id,
    aliasName: row.alias_name,
    area: row.area,
    phoneMasked: maskPhoneE164(row.phone_e164),
  }));
}
