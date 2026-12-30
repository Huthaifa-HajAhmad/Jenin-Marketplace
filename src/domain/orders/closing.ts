import type { ServiceMode } from '../pricing/fees';
import type { TransitionGuardInput, TransitionGuardResult } from './state-machine';

/**
 * Every way an order can end without a sale. A paid order is never closed here: it needs a refund.
 *
 * | Who    | Until when                                                                     |
 * |--------|--------------------------------------------------------------------------------|
 * | Buyer  | The item reaches the shop, or it is collected when the shop held it all along. |
 * | Seller | The item reaches the shop.                                                     |
 * | Staff  | The order is paid.                                                             |
 */
export interface ClosingGuardInput extends TransitionGuardInput {
  serviceMode: ServiceMode;
}

/** Why staff close an order that was not paid. */
export const ORDER_CLOSE_CAUSES = ['no_show', 'buyer_request', 'item_problem'] as const;
export type OrderCloseCause = (typeof ORDER_CLOSE_CAUSES)[number];

export const ORDER_CLOSE_CAUSE_LABELS_AR: Record<OrderCloseCause, string> = {
  no_show: 'المشتري لم يستلم الطلب',
  buyer_request: 'المشتري طلب الإلغاء',
  item_problem: 'مشكلة في القطعة',
};

/** What the reports count: `not_collected` is a failed handover, the others are plain cancellations. */
export type CancellationType = 'pre_custody_cancel' | 'buyer_delay_cancel' | 'shop_cancel' | 'not_collected';

const refuse = (error: string): TransitionGuardResult => ({ ok: false, status: 409, error });

/** The shop held this item before the order, so nobody brought it in for the buyer. */
function isWaitingAtShopForOwner(order: ClosingGuardInput): boolean {
  return order.serviceMode === 'managed' && order.status === 'ready_for_handover' && order.paymentStatus === 'outstanding';
}

/**
 * A direct delivery never passes through the shop, so the seller's confirmation is the limit there:
 * after it, the courier may be on the way. The same is true for a delivery that is ready at the shop.
 */
export function canBuyerCancelOrder(order: ClosingGuardInput): TransitionGuardResult {
  if (
    order.fulfillmentMethod === 'direct_courier' &&
    (order.status === 'confirmed_preparing' || order.status === 'ready_for_handover')
  ) {
    return refuse('أكّد البائع الطلب وقد يكون في الطريق إليك. تواصل مع المحل للإلغاء.');
  }
  if (order.fulfillmentMethod === 'shop_pickup' && isWaitingAtShopForOwner(order)) return { ok: true };
  return canCancelOrderBeforeCustody(order);
}

export function canCancelOrderBeforeCustody(order: TransitionGuardInput): TransitionGuardResult {
  if (order.status === 'completed' || order.status === 'cancelled') {
    return refuse('لا يمكن إلغاء هذا الطلب في مرحلته الحالية.');
  }
  if (order.custodyStatus !== 'with_seller') {
    return refuse('القطعة في المحل أو مع التوصيل. تواصل مع المحل لإلغاء الطلب.');
  }
  return { ok: true };
}

/**
 * Staff may close any unpaid order. `no_show` counts against the buyer, so it needs an item that was
 * really waiting for them: a pickup whose collection time is over, or a delivery that was on its way.
 */
export function canStaffCloseOrder(
  order: TransitionGuardInput,
  cause: OrderCloseCause,
  collection: { expiresAt: string | null; nowIso: string },
): TransitionGuardResult {
  if (order.status === 'completed' || order.status === 'cancelled' || order.paymentStatus !== 'outstanding') {
    return refuse('انتهى هذا الطلب من قبل. المبلغ المدفوع يعود للمشتري بالاسترداد فقط.');
  }
  if (cause !== 'no_show') return { ok: true };
  if (order.fulfillmentMethod === 'direct_courier') {
    return order.status === 'pending_seller_confirmation' ? refuse('لم يؤكد البائع الطلب بعد، فلم يُرسل شيء للمشتري.') : { ok: true };
  }
  if (order.custodyStatus === 'with_seller') return refuse('لم تصل القطعة إلى المحل بعد.');
  if (order.fulfillmentMethod === 'shop_pickup' && !(collection.expiresAt !== null && collection.expiresAt <= collection.nowIso)) {
    return refuse('ما زال لدى المشتري وقت للاستلام.');
  }
  return { ok: true };
}
