import { ALLOWED_CATEGORIES, CONDITION_GRADES } from '@domain/listings/rules';
import type { CatalogSort } from '@shared/contracts/api';
import type { CatalogFilters } from '@web/components/listings/catalog-query';

export type FilterState = Omit<CatalogFilters, 'sellerId'>;

export const DEFAULT_FILTERS: FilterState = {
  q: '',
  category: 'all',
  sellerChannel: 'all',
  condition: 'all',
  area: '',
  minPrice: '',
  maxPrice: '',
  minDiscountPct: 0,
  inspectedOnly: false,
  negotiableOnly: false,
  sort: 'newest',
};

export const DISCOUNT_STEPS = [0, 15, 25, 40, 50] as const;

const CHANNELS = ['personal', 'merchant'] as const;
// Listed here because importing the server's schema would add the whole validation library to the page.
const SORTS: readonly CatalogSort[] = ['newest', 'price_asc', 'price_desc'];

/** The value from the address when the page offers it, otherwise the default. An edited link must still open. */
function oneOf<T, D>(offered: readonly T[], value: unknown, fallback: D): T | D {
  return offered.find((option) => option === value) ?? fallback;
}

/** Reads the browse filters from the page address, for example "?q=جاكيت&category=jackets". */
export function filtersFromAddress(address: URLSearchParams): FilterState {
  const text = (name: string) => address.get(name) ?? '';
  return {
    q: text('q'),
    category: oneOf(ALLOWED_CATEGORIES, address.get('category'), DEFAULT_FILTERS.category),
    sellerChannel: oneOf(CHANNELS, address.get('channel'), 'all'),
    condition: oneOf(CONDITION_GRADES, address.get('condition'), DEFAULT_FILTERS.condition),
    area: text('area'),
    minPrice: text('min'),
    maxPrice: text('max'),
    minDiscountPct: oneOf(DISCOUNT_STEPS, Number(address.get('discount')), 0),
    inspectedOnly: address.has('inspected'),
    negotiableOnly: address.has('negotiable'),
    sort: oneOf(SORTS, address.get('sort'), 'newest'),
  };
}

/** Writes only the filters that differ from the default, so a plain browse page keeps a plain address. */
export function filtersToAddress(filters: FilterState, sellerId: string): URLSearchParams {
  const entries: Array<[name: string, value: string, isDefault: boolean]> = [
    ['seller', sellerId, sellerId === ''],
    ['q', filters.q, filters.q === ''],
    ['category', filters.category, filters.category === 'all'],
    ['channel', filters.sellerChannel, filters.sellerChannel === 'all'],
    ['condition', filters.condition, filters.condition === 'all'],
    ['area', filters.area, filters.area === ''],
    ['min', filters.minPrice, filters.minPrice === ''],
    ['max', filters.maxPrice, filters.maxPrice === ''],
    ['discount', String(filters.minDiscountPct), filters.minDiscountPct === 0],
    ['inspected', '1', !filters.inspectedOnly],
    ['negotiable', '1', !filters.negotiableOnly],
    ['sort', filters.sort, filters.sort === 'newest'],
  ];
  return new URLSearchParams(entries.filter(([, , isDefault]) => !isDefault).map(([name, value]) => [name, value]));
}
