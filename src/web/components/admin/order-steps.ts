import { canArriveAtHub, canCompleteHandover, canDispatchToCourier, type TransitionGuardInput } from '@domain/orders/state-machine';
import type { AdminOrder } from '@web/components/admin/OrderRow';

/** Shop pickups are paid at the shop; every delivery is paid to the courier. */
export function custodianOf(order: AdminOrder): 'shop' | 'courier' {
  return order.fulfillmentMethod === 'shop_pickup' ? 'shop' : 'courier';
}

/** Finished orders need nothing more from staff, unless a dispute holds the money. */
export function isFinished(order: AdminOrder): boolean {
  return (order.status === 'completed' || order.status === 'cancelled') && !order.isDisputed;
}

/** True when staff can record handing an order to the courier company. */
export function canDispatchOrder(order: AdminOrder): boolean {
  const deliveryFeeAgorot = order.quotedDeliveryFeeAgorot ?? 0;
  const guardInput = { ...order, quotedDeliveryFeeAgorot: deliveryFeeAgorot } as TransitionGuardInput;
  return !order.isParcelIncomplete && canDispatchToCourier(guardInput).ok;
}

/** What staff can do now with an open order. The server checks the same two rules again. */
export function openOrderStep(order: AdminOrder): 'arrive' | 'handover' | 'wait' {
  const deliveryFeeAgorot = order.quotedDeliveryFeeAgorot ?? 0;
  const guardInput = { ...order, quotedDeliveryFeeAgorot: deliveryFeeAgorot } as TransitionGuardInput;
  if (canCompleteHandover(guardInput, { custodian: custodianOf(order), deliveryFeeAgorot }).ok) return 'handover';
  return canArriveAtHub(guardInput).ok ? 'arrive' : 'wait';
}
