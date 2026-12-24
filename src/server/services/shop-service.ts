import type { ShopDetails, ShopResponse } from '../../shared/contracts/shop';
import type { AppDb } from '../db/connection';
import { shopDetails } from '../db/schema';

const SHOP_ID = 1;

export function getShop(db: AppDb, staffWhatsapp: string | undefined): ShopResponse {
  const row = db.select().from(shopDetails).get();
  const fallback = staffWhatsapp ? `+${staffWhatsapp}` : null;
  const shop = row
    ? { name: row.name, address: row.address, hours: row.hours, phone: row.phone, whatsapp: row.whatsapp, mapUrl: row.mapUrl }
    : null;
  return { shop, contact: { phone: shop?.phone ?? fallback, whatsapp: shop?.whatsapp ?? fallback } };
}

export function saveShop(db: AppDb, adminId: string, details: ShopDetails, nowIso: string) {
  const row = { ...details, updatedById: adminId, updatedAt: nowIso };
  db.insert(shopDetails).values({ id: SHOP_ID, ...row }).onConflictDoUpdate({ target: shopDetails.id, set: row }).run();
}
