import { describe, expect, it } from 'vitest';
import { cartTotals } from '../../src/web/components/cart/cart-totals';

const group = (...items: Array<{ unitPriceAgorot: number; quantity: number }>) => ({ items });
const TWO_SELLERS = [group({ unitPriceAgorot: 17000, quantity: 1 }), group({ unitPriceAgorot: 5000, quantity: 2 }, { unitPriceAgorot: 950, quantity: 1 })];

describe('cart totals follow the delivery rule the server charges', () => {
  it('adds quantities and charges nothing for shop pickup', () => {
    expect(cartTotals(TWO_SELLERS, 'shop_pickup', 2000)).toEqual({
      itemCount: 4, itemsAgorot: 27950, deliveryAgorot: 0, totalAgorot: 27950,
    });
  });

  it('charges one fee for the whole hub parcel', () => {
    expect(cartTotals(TWO_SELLERS, 'hub_delivery', 2000)).toMatchObject({ deliveryAgorot: 2000, totalAgorot: 29950 });
  });

  it('charges one fee per seller order for a direct courier', () => {
    expect(cartTotals(TWO_SELLERS, 'direct_courier', 2000)).toMatchObject({ deliveryAgorot: 4000, totalAgorot: 31950 });
  });
});
