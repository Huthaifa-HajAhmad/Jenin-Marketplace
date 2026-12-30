import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { formatShekels, normalizeArabicSearch } from '../../shared/arabic/normalize';
import { buildFtsMatchQuery } from './listing-search';
import { enqueueNotificationEvent } from './notification-queue-service';

export interface SavedSearchMatchPreviewDto {
  listingId: string;
  titleAr: string;
  priceAgorot: number;
  area: string;
  sizeLabel: string;
  matchedAt: string;
}

export interface SavedSearchRow {
  id: string;
  user_id: string;
  label_ar: string;
  query_text: string | null;
  category: string | null;
  seller_channel: 'personal' | 'merchant' | null;
  condition: string | null;
  area: string | null;
  size_label: string | null;
  min_price_agorot: number | null;
  max_price_agorot: number | null;
  inspected_only: number;
  negotiable_only: number;
  is_active: number;
  last_checked_at: string;
  created_at: string;
  updated_at: string;
}

function findMatchingSaleListings(
  sqlite: Database.Database,
  search: SavedSearchRow,
  nowIso: string,
): Array<{ id: string; title_ar: string; price_agorot: number; area: string; size_label: string }> {
  // Donations are strictly excluded from all discovery saved searches.
  const variantConds: string[] = [
    `(lv.physical_stock - COALESCE((
      SELECT SUM(r.qty)
      FROM inventory_reservations r
      WHERE r.variant_id = lv.id
        AND r.status = 'active'
        AND (r.expires_at IS NULL OR r.expires_at > ?)
    ), 0)) > 0`,
  ];
  const variantArgs: unknown[] = [nowIso];

  if (search.size_label && search.size_label.trim()) {
    variantConds.push('LOWER(lv.size_label) = LOWER(?)');
    variantArgs.push(search.size_label.trim());
  }
  if (search.min_price_agorot !== null) {
    variantConds.push('COALESCE(lv.variant_price_agorot, l.price_agorot) >= ?');
    variantArgs.push(search.min_price_agorot);
  }
  if (search.max_price_agorot !== null) {
    variantConds.push('COALESCE(lv.variant_price_agorot, l.price_agorot) <= ?');
    variantArgs.push(search.max_price_agorot);
  }

  const conds: string[] = [
    "l.listing_type = 'sale'",
    "l.moderation_status = 'active'",
    'l.expires_at > ?',
    'l.seller_id != ?',
    'EXISTS (SELECT 1 FROM matching_variants mv WHERE mv.listing_id = l.id)',
  ];
  const args: unknown[] = [nowIso, search.user_id];

  let ftsJoin = '';
  const ftsQuery = search.query_text ? buildFtsMatchQuery(search.query_text) : null;
  if (ftsQuery) {
    ftsJoin = 'INNER JOIN listings_fts fts ON fts.listing_id = l.id';
    conds.push('listings_fts MATCH ?');
    args.push(ftsQuery);
  }
  if (search.category && search.category !== 'all') {
    conds.push('l.category = ?');
    args.push(search.category);
  }
  if (search.seller_channel) {
    conds.push('l.seller_channel = ?');
    args.push(search.seller_channel);
  }
  if (search.condition && search.condition !== 'all') {
    conds.push('l.condition = ?');
    args.push(search.condition);
  }
  if (search.area && normalizeArabicSearch(search.area)) {
    conds.push('town_matches(l.area, ?) = 1');
    args.push(search.area.trim());
  }
  if (search.inspected_only) conds.push('l.is_inspected = 1');
  if (search.negotiable_only) conds.push('l.is_negotiable = 1');

  return sqlite
    .prepare(
      `WITH matching_variants AS (
         SELECT
           lv.listing_id,
           lv.size_label,
           COALESCE(lv.variant_price_agorot, l.price_agorot) AS effective_price_agorot,
           lv.created_at
         FROM listing_variants lv
         INNER JOIN listings l ON l.id = lv.listing_id
         WHERE ${variantConds.join(' AND ')}
       )
       SELECT
         l.id,
         l.title_ar,
         (
           SELECT mv.effective_price_agorot
           FROM matching_variants mv
           WHERE mv.listing_id = l.id
           ORDER BY mv.effective_price_agorot ASC, mv.created_at ASC
           LIMIT 1
         ) AS price_agorot,
         l.area,
         (
           SELECT mv.size_label
           FROM matching_variants mv
           WHERE mv.listing_id = l.id
           ORDER BY mv.effective_price_agorot ASC, mv.created_at ASC
           LIMIT 1
         ) AS size_label
       FROM listings l ${ftsJoin}
       WHERE ${conds.join(' AND ')}
       ORDER BY l.created_at DESC LIMIT 30`,
    )
    .all(...variantArgs, ...args) as Array<{
    id: string;
    title_ar: string;
    price_agorot: number;
    area: string;
    size_label: string;
  }>;
}

export function evaluateSavedSearchMatches(
  sqlite: Database.Database,
  now = new Date(),
  opts: { userId?: string; savedSearchId?: string } = {},
): { newMatchesCount: number; matches: SavedSearchMatchPreviewDto[] } {
  const nowIso = now.toISOString();
  const conds = ['is_active = 1'];
  const args: unknown[] = [];
  if (opts.userId) {
    conds.push('user_id = ?');
    args.push(opts.userId);
  }
  if (opts.savedSearchId) {
    conds.push('id = ?');
    args.push(opts.savedSearchId);
  }

  const searches = sqlite
    .prepare(`SELECT * FROM saved_searches WHERE ${conds.join(' AND ')}`)
    .all(...args) as SavedSearchRow[];

  const runTx = sqlite.transaction(() => {
    let totalNew = 0;
    const allNewMatches: SavedSearchMatchPreviewDto[] = [];
    const insertMatch = sqlite.prepare(
      `INSERT OR IGNORE INTO saved_search_matches (id, saved_search_id, listing_id, matched_at)
       VALUES (?, ?, ?, ?)`,
    );
    const touchSearch = sqlite.prepare(
      'UPDATE saved_searches SET last_checked_at = ?, updated_at = ? WHERE id = ?',
    );

    for (const s of searches) {
      const candidates = findMatchingSaleListings(sqlite, s, nowIso);
      const newlyMatched: typeof candidates = [];

      for (const item of candidates) {
        const res = insertMatch.run(`ssm_${crypto.randomUUID().slice(0, 12)}`, s.id, item.id, nowIso);
        if (res.changes > 0) {
          newlyMatched.push(item);
          totalNew += 1;
          allNewMatches.push({
            listingId: item.id,
            titleAr: item.title_ar,
            priceAgorot: item.price_agorot,
            area: item.area,
            sizeLabel: item.size_label,
            matchedAt: nowIso,
          });
        }
      }

      touchSearch.run(nowIso, nowIso, s.id);

      for (const item of newlyMatched) {
        enqueueNotificationEvent(
          sqlite,
          {
            recipientUserId: s.user_id,
            category: 'discovery',
            eventType: 'saved_search_match',
            entityType: 'saved_search',
            entityId: s.id,
            dedupeKey: `saved_search_match:${s.id}:${item.id}`,
            titleAr: 'تطابق جديد لبحثك المحفوظ',
            bodyAr: `توفرت قطعة مطابقة لبحثك «${s.label_ar}»: "${item.title_ar}" بسعر \u2066${formatShekels(item.price_agorot)}\u2069 في ${item.area}.`,
            actionPath: `/items/${item.id}`,
            payload: { savedSearchId: s.id, listingId: item.id },
          },
          now,
        );
      }
    }

    return { newMatchesCount: totalNew, matches: allNewMatches };
  });

  return runTx.immediate();
}
