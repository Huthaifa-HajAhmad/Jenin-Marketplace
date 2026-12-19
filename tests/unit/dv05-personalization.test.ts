import { expect, it } from 'vitest';
import { rankByPreference } from '../../src/domain/listings/preference';

it('prioritizes a chosen category without moving personal slots or increasing any shop share', () => {
  const items = ['shop', 'shop', 'personal', 'other', 'personal', 'shop'].map((id, i) => ({
    seller: { id }, sellerChannel: id === 'personal' ? 'personal' as const : 'merchant' as const,
    category: i >= 3 ? 'dresses' : 'jeans', id: i,
  }));
  const ranked = rankByPreference(items, 'dresses');
  expect(ranked.map(x => x.id)).toEqual([5, 0, 4, 3, 2, 1]);
  expect(rankByPreference(items, '').map(x => x.id)).toEqual([0, 1, 2, 3, 4, 5]);
});
