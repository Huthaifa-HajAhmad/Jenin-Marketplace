import type Database from 'better-sqlite3';
import type { ListingType, SellerChannel } from '../../domain/pricing/fees';
import { expandSearchGroups, normalizeArabicSearch } from '../../shared/arabic/normalize';
import type { CatalogSort } from '../../shared/contracts/api';

const SORT_SQL: Record<CatalogSort, string> = {
  newest: 'l.created_at DESC, l.rowid ASC',
  price_asc: 'l.price_agorot ASC, l.created_at DESC, l.rowid ASC',
  price_desc: 'l.price_agorot DESC, l.created_at DESC, l.rowid ASC',
};

export interface SearchListingsParams {
  q?: string;
  sellerId?: string;
  category?: string;
  sellerChannel?: 'all' | SellerChannel;
  listingType?: 'all' | ListingType;
  condition?: string;
  area?: string;
  minPriceAgorot?: number;
  maxPriceAgorot?: number;
  inspectedOnly?: boolean;
  negotiableOnly?: boolean;
  minDiscountPct?: number;
  sort?: CatalogSort;
  limit?: number;
  offset?: number;
}

function escapeFtsTerm(term: string): string {
  return term.replace(/"/g, '""');
}

export function buildFtsMatchQuery(rawQuery: string): string | null {
  const groups = expandSearchGroups(rawQuery);
  if (groups.length === 0) return null;

  const groupExprs = groups.map((variants) => {
    const terms = variants.map((variant) => {
      const tokens = variant.split(' ').filter(Boolean);
      if (tokens.length > 1) {
        return `"${escapeFtsTerm(tokens.join(' '))}"*`;
      }
      return `"${escapeFtsTerm(variant)}"*`;
    });
    return terms.length === 1 ? terms[0]! : `(${terms.join(' OR ')})`;
  });

  return groupExprs.join(' AND ');
}

interface Candidate {
  id: string;
  seller_id: string;
  seller_channel: SellerChannel;
}

function sameShop(a: Candidate, b: Candidate) {
  return a.seller_channel === 'merchant' && b.seller_channel === 'merchant' && a.seller_id === b.seller_id;
}

// Start at the beginning so the two-in-a-row rule also applies across pages.
function pageIds(rows: Candidate[], offset: number, limit: number) {
  if (offset >= rows.length) return [];
  const end = Math.min(rows.length, offset + limit);
  for (let i = 2; i < end; i++) {
    const last = rows[i - 1]!;
    if (!sameShop(last, rows[i - 2]!)) continue;
    let next = i;
    while (next < rows.length && sameShop(last, rows[next]!)) next++;
    if (next === rows.length) break;
    if (next === i) continue;
    // Move the alternative forward, keeping skipped listings in their original order.
    const alternative = rows[next]!;
    rows.copyWithin(i + 1, i, next);
    rows[i] = alternative;
  }
  return rows.slice(offset, end).map(row => row.id);
}

function availableVariant(params: SearchListingsParams, args: unknown[], nowIso: string) {
  const variantFilters: string[] = [
    `(lv.physical_stock - COALESCE((
      SELECT SUM(r.qty)
      FROM inventory_reservations r
      WHERE r.variant_id = lv.id AND r.status = 'active' AND (r.expires_at IS NULL OR r.expires_at > ?)
    ), 0)) > 0`,
  ];
  args.push(nowIso);

  if (params.minPriceAgorot !== undefined) {
    variantFilters.push('COALESCE(lv.variant_price_agorot, l.price_agorot) >= ?');
    args.push(params.minPriceAgorot);
  }
  if (params.maxPriceAgorot !== undefined) {
    variantFilters.push('COALESCE(lv.variant_price_agorot, l.price_agorot) <= ?');
    args.push(params.maxPriceAgorot);
  }

  return `EXISTS (SELECT 1 FROM listing_variants lv WHERE lv.listing_id = l.id AND ${variantFilters.join(' AND ')})`;
}

function addFilters(params: SearchListingsParams, conditions: string[], args: unknown[]) {
  if (params.sellerId && params.sellerId.trim()) {
    conditions.push('l.seller_id = ?');
    args.push(params.sellerId.trim());
  }
  if (params.category && params.category !== 'all') {
    conditions.push('l.category = ?');
    args.push(params.category);
  }
  if (params.sellerChannel && params.sellerChannel !== 'all') {
    conditions.push('l.seller_channel = ?');
    args.push(params.sellerChannel);
  }
  if (params.listingType && params.listingType !== 'all') {
    conditions.push('l.listing_type = ?');
    args.push(params.listingType);
  }
  if (params.condition && params.condition !== 'all') {
    conditions.push('l.condition = ?');
    args.push(params.condition);
  }
  if (params.area && normalizeArabicSearch(params.area)) {
    conditions.push('town_matches(l.area, ?) = 1');
    args.push(params.area.trim());
  }
  if (params.inspectedOnly) {
    conditions.push('l.is_inspected = 1');
  }
  if (params.negotiableOnly) {
    conditions.push('l.is_negotiable = 1');
  }
  if (params.minDiscountPct !== undefined && params.minDiscountPct > 0) {
    conditions.push('l.discount_pct >= ?');
    args.push(params.minDiscountPct);
  }
}

export function catalogPage(sqlite: Database.Database, params: SearchListingsParams, nowIso: string) {
  const conditions: string[] = [
    "l.moderation_status = 'active'",
    `(l.listing_type = 'sale' OR NOT EXISTS (
      SELECT 1 FROM donation_requests d
      WHERE d.listing_id = l.id AND d.status IN ('selected', 'completed')
    ))`,
    'l.expires_at > ?',
  ];
  const args: unknown[] = [nowIso];

  conditions.push(availableVariant(params, args, nowIso));
  const ftsQuery = params.q ? buildFtsMatchQuery(params.q) : null;
  let ftsJoin = '';
  if (ftsQuery) {
    ftsJoin = 'INNER JOIN listings_fts fts ON fts.listing_id = l.id';
    conditions.push('listings_fts MATCH ?');
    args.push(ftsQuery);
  }

  addFilters(params, conditions, args);
  const sort = params.sort ?? 'newest';
  const candidates = sqlite.prepare<unknown[], Candidate>(`
    SELECT l.id, l.seller_id, l.seller_channel
    FROM listings l
    ${ftsJoin}
    WHERE ${conditions.join(' AND ')}
    ORDER BY ${SORT_SQL[sort]}
  `).all(...args);
  const offset = Math.max(0, params.offset ?? 0);
  const limit = Math.min(100, Math.max(1, params.limit ?? 40));
  // Preserve strict price ordering when the buyer explicitly sorts by price.
  const ids = sort === 'newest'
    ? pageIds(candidates, offset, limit)
    : candidates.slice(offset, offset + limit).map((row) => row.id);
  return { total: candidates.length, ids };
}
