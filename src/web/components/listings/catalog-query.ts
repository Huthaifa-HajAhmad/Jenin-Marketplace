import { parseShekelsToAgorot } from '@shared/arabic/normalize';
import type { CatalogSort } from '@shared/contracts/api';
import type { ListingItemDto } from '@web/lib/api';
import { apiFetch } from '@web/lib/http';

/** How many listing cards one "عرض المزيد" (show more) press loads. */
export const CATALOG_PAGE_SIZE = 24;

export interface CatalogFilters {
  q: string;
  category: string;
  sellerChannel: 'all' | 'personal' | 'merchant';
  condition: string;
  area: string;
  minPrice: string;
  maxPrice: string;
  minDiscountPct: number;
  inspectedOnly: boolean;
  negotiableOnly: boolean;
  sort: CatalogSort;
  sellerId: string;
}

/** True when both prices are valid numbers and the minimum is greater than the maximum. */
export function hasInvalidPriceRange(filters: Pick<CatalogFilters, 'minPrice' | 'maxPrice'>): boolean {
  const minRaw = filters.minPrice.trim();
  const maxRaw = filters.maxPrice.trim();
  if (!minRaw || !maxRaw) return false;
  const minAgorot = parseShekelsToAgorot(minRaw);
  const maxAgorot = parseShekelsToAgorot(maxRaw);
  return minAgorot !== null && maxAgorot !== null && minAgorot > maxAgorot;
}

/** Adds a text filter only when it holds more than spaces. */
function setTrimmed(sp: URLSearchParams, key: string, value: string) {
  if (value.trim()) sp.set(key, value.trim());
}

/** Adds a choice filter only when it narrows the list ("all" means no filter). */
function setUnlessAll(sp: URLSearchParams, key: string, value: string) {
  if (value !== 'all') sp.set(key, value);
}

/**
 * One page of sale listings. The server reads offset (how many to skip) and
 * limit (how many to return); `total` counts every match, so the page knows
 * whether more cards remain.
 */
export function fetchCatalogPage(filters: CatalogFilters, offset: number, limit = CATALOG_PAGE_SIZE) {
  const sp = new URLSearchParams();
  // The search text goes first so the address reads "/api/listings?q=...".
  setTrimmed(sp, 'q', filters.q);
  setUnlessAll(sp, 'category', filters.category);
  setUnlessAll(sp, 'sellerChannel', filters.sellerChannel);
  sp.set('listingType', 'sale');
  setUnlessAll(sp, 'condition', filters.condition);
  setTrimmed(sp, 'area', filters.area);
  setTrimmed(sp, 'minPrice', filters.minPrice);
  setTrimmed(sp, 'maxPrice', filters.maxPrice);
  if (filters.minDiscountPct > 0) sp.set('minDiscountPct', String(filters.minDiscountPct));
  if (filters.inspectedOnly) sp.set('inspectedOnly', 'true');
  if (filters.negotiableOnly) sp.set('negotiableOnly', 'true');
  if (filters.sort !== 'newest') sp.set('sort', filters.sort);
  if (filters.sellerId) sp.set('sellerId', filters.sellerId);
  sp.set('limit', String(limit));
  sp.set('offset', String(offset));
  return apiFetch<{ items: ListingItemDto[]; total: number }>(`/api/listings?${sp.toString()}`);
}
