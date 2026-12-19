interface RankableListing {
  category: string;
  sellerChannel: 'personal' | 'merchant';
  seller: { id: string };
}

// Reorder personal listings among themselves and each shop's listings within its own slots.
export function rankByPreference<T extends RankableListing>(items: T[], preferred: string): T[] {
  if (!preferred) return items;
  const slots = new Map<string, number[]>();
  items.forEach((item, index) => {
    const key = item.sellerChannel === 'personal' ? 'personal' : 'shop:' + item.seller.id;
    const group = slots.get(key) ?? [];
    group.push(index);
    slots.set(key, group);
  });
  const ranked = items.slice();
  for (const indices of slots.values()) {
    const group = indices.map(index => items[index]!);
    group.sort((a, b) => Number(b.category === preferred) - Number(a.category === preferred));
    indices.forEach((slot, i) => { ranked[slot] = group[i]!; });
  }
  return ranked;
}
