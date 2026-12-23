import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTERS, filtersFromAddress, filtersToAddress } from '../../src/web/components/listings/catalog-address';

describe('browse filters in the page address', () => {
  it('leaves the address empty when nothing is filtered', () => {
    expect(filtersToAddress(DEFAULT_FILTERS, '').toString()).toBe('');
  });

  it('reads back exactly what it wrote, including spaces while typing', () => {
    const filters = {
      ...DEFAULT_FILTERS, q: 'جاكيت شتوي', category: 'jackets', sellerChannel: 'merchant' as const, condition: 'like_new',
      area: 'سيلة ', minPrice: '٥٠', maxPrice: '200', minDiscountPct: 25, inspectedOnly: true, negotiableOnly: true, sort: 'price_asc' as const,
    };
    const address = filtersToAddress(filters, 'usr_1');
    expect(address.get('seller')).toBe('usr_1');
    expect(filtersFromAddress(new URLSearchParams(address.toString()))).toEqual(filters);
  });

  it('ignores values the page does not offer, so an edited link still opens', () => {
    const address = new URLSearchParams('category=cars&channel=x&condition=broken&sort=random&discount=abc');
    expect(filtersFromAddress(address)).toEqual(DEFAULT_FILTERS);
  });
});
