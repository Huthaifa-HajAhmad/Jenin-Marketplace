import { expect, it } from 'vitest';
import { canStaffCloseOrder } from '../../src/domain/orders/closing';

it('never closes a paid order, because its money must go back through a refund', () => {
  const order = { status: 'ready_for_handover', custodyStatus: 'at_hub', fulfillmentMethod: 'shop_pickup', quotedDeliveryFeeAgorot: 0 } as const;
  const collection = { expiresAt: null, nowIso: '2026-12-25T10:00:00.000Z' };
  expect(canStaffCloseOrder({ ...order, paymentStatus: 'outstanding' }, 'buyer_request', collection)).toEqual({ ok: true });
  expect(canStaffCloseOrder({ ...order, paymentStatus: 'collected' }, 'buyer_request', collection)).toMatchObject({ ok: false, status: 409 });
});
