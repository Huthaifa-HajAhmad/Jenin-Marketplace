import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { CATEGORY_SPECS, isAllowedCategory } from '../../domain/listings/rules';
import {
  evaluateSavedSearchMatches,
  type SavedSearchMatchPreviewDto,
  type SavedSearchRow,
} from './saved-search-matcher';

export {
  addFavorite,
  isListingFavorited,
  listUserFavorites,
  removeFavorite,
  type FavoriteItemDto,
} from './favorites-service';
export { evaluateSavedSearchMatches, type SavedSearchMatchPreviewDto };

export interface SavedSearchDto {
  id: string;
  labelAr: string;
  queryText: string | null;
  category: string | null;
  sellerChannel: 'personal' | 'merchant' | null;
  condition: string | null;
  area: string | null;
  sizeLabel: string | null;
  minPriceAgorot: number | null;
  maxPriceAgorot: number | null;
  inspectedOnly: boolean;
  negotiableOnly: boolean;
  isActive: boolean;
  lastCheckedAt: string;
  createdAt: string;
  newMatchesCount: number;
  recentMatches: SavedSearchMatchPreviewDto[];
}

export interface CreateSavedSearchInput {
  labelAr?: string;
  queryText?: string;
  category?: string;
  sellerChannel?: 'personal' | 'merchant';
  condition?: string;
  area?: string;
  sizeLabel?: string;
  minPriceAgorot?: number;
  maxPriceAgorot?: number;
  inspectedOnly?: boolean;
  negotiableOnly?: boolean;
}

function hydrateSavedSearch(sqlite: Database.Database, row: SavedSearchRow, nowIso: string): SavedSearchDto {
  const recent = sqlite
    .prepare(
      `SELECT m.listing_id, m.matched_at, l.title_ar, l.price_agorot, l.area, l.size_label
       FROM saved_search_matches m
       INNER JOIN listings l ON l.id = m.listing_id
       WHERE m.saved_search_id = ?
         AND l.listing_type = 'sale' AND l.moderation_status = 'active' AND l.expires_at > ?
       ORDER BY m.matched_at DESC LIMIT 5`,
    )
    .all(row.id, nowIso) as Array<{
    listing_id: string;
    matched_at: string;
    title_ar: string;
    price_agorot: number;
    area: string;
    size_label: string;
  }>;

  return {
    id: row.id,
    labelAr: row.label_ar,
    queryText: row.query_text,
    category: row.category,
    sellerChannel: row.seller_channel,
    condition: row.condition,
    area: row.area,
    sizeLabel: row.size_label,
    minPriceAgorot: row.min_price_agorot,
    maxPriceAgorot: row.max_price_agorot,
    inspectedOnly: Boolean(row.inspected_only),
    negotiableOnly: Boolean(row.negotiable_only),
    isActive: Boolean(row.is_active),
    lastCheckedAt: row.last_checked_at,
    createdAt: row.created_at,
    newMatchesCount: recent.length,
    recentMatches: recent.map((r) => ({
      listingId: r.listing_id,
      titleAr: r.title_ar,
      priceAgorot: r.price_agorot,
      area: r.area,
      sizeLabel: r.size_label,
      matchedAt: r.matched_at,
    })),
  };
}

export function createSavedSearch(
  sqlite: Database.Database,
  userId: string,
  input: CreateSavedSearchInput,
  now = new Date(),
): SavedSearchDto {
  const id = `ss_${crypto.randomUUID().slice(0, 12)}`;
  const nowIso = now.toISOString();
  const catKey = input.category?.trim();
  const catLabel = catKey && isAllowedCategory(catKey) ? CATEGORY_SPECS[catKey].labelAr : null;
  const label = input.labelAr?.trim() || input.queryText?.trim() || catLabel || 'بحث محفوظ جديد';

  sqlite
    .prepare(
      `INSERT INTO saved_searches (
        id, user_id, label_ar, query_text, category, seller_channel, condition,
        area, size_label, min_price_agorot, max_price_agorot,
        inspected_only, negotiable_only, is_active, last_checked_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    )
    .run(
      id,
      userId,
      label,
      input.queryText?.trim() || null,
      input.category && input.category !== 'all' ? input.category : null,
      input.sellerChannel ?? null,
      input.condition && input.condition !== 'all' ? input.condition : null,
      input.area?.trim() || null,
      input.sizeLabel?.trim() || null,
      input.minPriceAgorot ?? null,
      input.maxPriceAgorot ?? null,
      input.inspectedOnly ? 1 : 0,
      input.negotiableOnly ? 1 : 0,
      nowIso,
      nowIso,
      nowIso,
    );

  const row = sqlite.prepare('SELECT * FROM saved_searches WHERE id = ?').get(id) as SavedSearchRow;
  return hydrateSavedSearch(sqlite, row, nowIso);
}

export function listSavedSearches(sqlite: Database.Database, userId: string, now = new Date()): SavedSearchDto[] {
  const nowIso = now.toISOString();
  const rows = sqlite
    .prepare('SELECT * FROM saved_searches WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId) as SavedSearchRow[];
  return rows.map((r) => hydrateSavedSearch(sqlite, r, nowIso));
}

export function updateSavedSearch(
  sqlite: Database.Database,
  userId: string,
  searchId: string,
  patch: { isActive?: boolean; labelAr?: string },
  now = new Date(),
): { ok: true; savedSearch: SavedSearchDto } | { ok: false; status: 404; error: string } {
  const existing = sqlite
    .prepare('SELECT * FROM saved_searches WHERE id = ? AND user_id = ?')
    .get(searchId, userId) as SavedSearchRow | undefined;
  if (!existing) return { ok: false, status: 404, error: 'البحث المحفوظ غير موجود.' };

  const nowIso = now.toISOString();
  sqlite
    .prepare('UPDATE saved_searches SET is_active = ?, label_ar = ?, updated_at = ? WHERE id = ?')
    .run(
      patch.isActive === undefined ? existing.is_active : patch.isActive ? 1 : 0,
      patch.labelAr?.trim() || existing.label_ar,
      nowIso,
      searchId,
    );

  const updated = sqlite.prepare('SELECT * FROM saved_searches WHERE id = ?').get(searchId) as SavedSearchRow;
  return { ok: true, savedSearch: hydrateSavedSearch(sqlite, updated, nowIso) };
}

export function deleteSavedSearch(
  sqlite: Database.Database,
  userId: string,
  searchId: string,
): { ok: true } | { ok: false; status: 404; error: string } {
  const res = sqlite.prepare('DELETE FROM saved_searches WHERE id = ? AND user_id = ?').run(searchId, userId);
  if (res.changes === 0) return { ok: false, status: 404, error: 'البحث المحفوظ غير موجود.' };
  return { ok: true };
}
