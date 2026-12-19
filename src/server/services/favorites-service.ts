import type Database from 'better-sqlite3';
import { computePriceDropPct, isQualifyingPriceDrop } from '../../domain/notifications/rules';

export interface FavoriteItemDto {
  listingId: string;
  titleAr: string;
  category: string;
  area: string;
  sizeLabel: string;
  currentPriceAgorot: number;
  lastSeenPriceAgorot: number;
  hasPriceDrop: boolean;
  priceDropAgorot: number;
  priceDropPct: number;
  thumbUrl: string | null;
  createdAt: string;
}

export function addFavorite(
  sqlite: Database.Database,
  userId: string,
  listingId: string,
  now = new Date(),
): { ok: true; isFavorited: true; lastSeenPriceAgorot: number } | { ok: false; status: 400 | 404; error: string } {
  const row = sqlite
    .prepare(
      `SELECT id, listing_type, moderation_status, price_agorot, expires_at
       FROM listings WHERE id = ?`,
    )
    .get(listingId) as
    | { id: string; listing_type: string; moderation_status: string; price_agorot: number; expires_at: string }
    | undefined;

  if (!row) {
    return { ok: false, status: 404, error: 'الإعلان غير موجود.' };
  }
  if (row.listing_type === 'donation') {
    return {
      ok: false,
      status: 400,
      error: 'لا يمكن إضافة عناصر التبرع إلى المفضلة؛ التبرعات خاصة ومستثناة من أدوات الاكتشاف.',
    };
  }
  if (row.moderation_status !== 'active' || row.expires_at <= now.toISOString()) {
    return { ok: false, status: 400, error: 'لا يمكن إضافة إعلان غير نشط إلى المفضلة.' };
  }

  sqlite
    .prepare(
      `INSERT INTO favorites (user_id, listing_id, last_seen_price_agorot, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, listing_id) DO NOTHING`,
    )
    .run(userId, listingId, row.price_agorot, now.toISOString());

  return { ok: true, isFavorited: true, lastSeenPriceAgorot: row.price_agorot };
}

export function removeFavorite(
  sqlite: Database.Database,
  userId: string,
  listingId: string,
): { ok: true; isFavorited: false } {
  sqlite.prepare('DELETE FROM favorites WHERE user_id = ? AND listing_id = ?').run(userId, listingId);
  return { ok: true, isFavorited: false };
}

export function isListingFavorited(
  sqlite: Database.Database,
  userId: string,
  listingId: string,
): boolean {
  const row = sqlite
    .prepare('SELECT 1 FROM favorites WHERE user_id = ? AND listing_id = ?')
    .get(userId, listingId);
  return Boolean(row);
}

export function listUserFavorites(
  sqlite: Database.Database,
  userId: string,
  now = new Date(),
): FavoriteItemDto[] {
  const nowIso = now.toISOString();
  const rows = sqlite
    .prepare(
      `SELECT
        f.listing_id,
        f.last_seen_price_agorot,
        f.created_at,
        l.title_ar,
        l.category,
        l.area,
        l.size_label,
        l.price_agorot,
        (
          SELECT lp.thumb_key FROM listing_photos lp
          WHERE lp.listing_id = l.id
          ORDER BY lp.sort_order ASC, lp.created_at ASC LIMIT 1
        ) AS thumb_key
       FROM favorites f
       INNER JOIN listings l ON l.id = f.listing_id
       WHERE f.user_id = ?
         AND l.listing_type = 'sale'
         AND l.moderation_status = 'active'
         AND l.expires_at > ?
       ORDER BY f.created_at DESC`,
    )
    .all(userId, nowIso) as Array<{
    listing_id: string;
    last_seen_price_agorot: number;
    created_at: string;
    title_ar: string;
    category: string;
    area: string;
    size_label: string;
    price_agorot: number;
    thumb_key: string | null;
  }>;

  return rows.map((r) => {
    const hasDrop = isQualifyingPriceDrop(r.last_seen_price_agorot, r.price_agorot);
    return {
      listingId: r.listing_id,
      titleAr: r.title_ar,
      category: r.category,
      area: r.area,
      sizeLabel: r.size_label,
      currentPriceAgorot: r.price_agorot,
      lastSeenPriceAgorot: r.last_seen_price_agorot,
      hasPriceDrop: hasDrop,
      priceDropAgorot: hasDrop ? r.last_seen_price_agorot - r.price_agorot : 0,
      priceDropPct: hasDrop ? computePriceDropPct(r.last_seen_price_agorot, r.price_agorot) : 0,
      thumbUrl: r.thumb_key ? `/uploads/${r.thumb_key}` : null,
      createdAt: r.created_at,
    };
  });
}
