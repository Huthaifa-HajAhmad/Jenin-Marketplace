import type { orderItems, orders } from '../db/schema';

type DbOrder = typeof orders.$inferSelect;
type DbOrderItem = typeof orderItems.$inferSelect;

function toPublicOrderItemDto(item: DbOrderItem) {
  return {
    id: item.id,
    listingId: item.listingId,
    variantId: item.variantId,
    sellerChannel: item.sellerChannel,
    serviceMode: item.serviceMode,
    titleArSnapshot: item.titleArSnapshot,
    descriptionArSnapshot: item.descriptionArSnapshot,
    photoUrlSnapshot: item.photoUrlSnapshot,
    sizeLabel: item.sizeLabel,
    colorAr: item.colorAr,
    quantity: item.quantity,
    unitPriceAgorot: item.unitPriceAgorot,
    lineTotalAgorot: item.lineTotalAgorot,
    returnPolicyCode: item.returnPolicyCode,
    returnWindowHours: item.returnWindowHours,
    offerId: item.offerId,
    inspectionId: item.inspectionId,
  };
}

/**
 * Buyer view of an order: strips internal disputeReason and seller payout/commission economics.
 */
export function toBuyerOrderDto(order: DbOrder, items: DbOrderItem[] = []) {
  return {
    id: order.id,
    checkoutGroupId: order.checkoutGroupId,
    sellerId: order.sellerId,
    sellerChannel: order.sellerChannel,
    serviceMode: order.serviceMode,
    fulfillmentMethod: order.fulfillmentMethod,
    status: order.status,
    custodyStatus: order.custodyStatus,
    paymentStatus: order.paymentStatus,
    subtotalAgorot: order.subtotalAgorot,
    quotedDeliveryFeeAgorot: order.quotedDeliveryFeeAgorot,
    deliveryFeeAgorot: order.deliveryFeeAgorot,
    returnPolicyCode: order.returnPolicyCode,
    returnWindowHours: order.returnWindowHours,
    isDisputed: order.isDisputed,
    confirmByAt: order.confirmByAt,
    readyByAt: order.readyByAt,
    confirmedAt: order.confirmedAt,
    arrivedAtHubAt: order.arrivedAtHubAt,
    handedOverAt: order.handedOverAt,
    refundedAt: order.refundedAt,
    createdAt: order.createdAt,
    items: items.map(toPublicOrderItemDto),
  };
}

/**
 * Seller view of an order: includes commission & net proceeds, strips internal complaint disputeReason.
 */
export function toSellerOrderDto(order: DbOrder, items: DbOrderItem[] = []) {
  return {
    id: order.id,
    checkoutGroupId: order.checkoutGroupId,
    sellerId: order.sellerId,
    sellerChannel: order.sellerChannel,
    serviceMode: order.serviceMode,
    fulfillmentMethod: order.fulfillmentMethod,
    status: order.status,
    custodyStatus: order.custodyStatus,
    paymentStatus: order.paymentStatus,
    subtotalAgorot: order.subtotalAgorot,
    quotedDeliveryFeeAgorot: order.quotedDeliveryFeeAgorot,
    deliveryFeeAgorot: order.deliveryFeeAgorot,
    commissionRateBps: order.commissionRateBps,
    commissionAgorot: order.commissionAgorot,
    sellerProceedsAgorot: order.sellerProceedsAgorot,
    inboundCostAgorot: order.inboundCostAgorot,
    returnPolicyCode: order.returnPolicyCode,
    returnWindowHours: order.returnWindowHours,
    isDisputed: order.isDisputed,
    confirmByAt: order.confirmByAt,
    readyByAt: order.readyByAt,
    confirmedAt: order.confirmedAt,
    confirmedLate: order.confirmedLate,
    arrivedAtHubAt: order.arrivedAtHubAt,
    handedOverAt: order.handedOverAt,
    refundedAt: order.refundedAt,
    hasPickupPhone: Boolean(order.sellerPickupPhone),
    createdAt: order.createdAt,
    items: items.map((it) => ({
      ...toPublicOrderItemDto(it),
      commissionRateBps: it.commissionRateBps,
      commissionAgorot: it.commissionAgorot,
    })),
  };
}

/**
 * Administrative/operator view: includes full custody, dispute, and cancellation metadata.
 */
export function toAdminOrderDto(order: DbOrder, items: DbOrderItem[] = []) {
  return {
    ...toSellerOrderDto(order, items),
    buyerId: order.buyerId,
    isDisputed: order.isDisputed,
    disputeReason: order.disputeReason,
    cancellationType: order.cancellationType,
    cancelReason: order.cancelReason,
    cancelledAt: order.cancelledAt,
    shippingConsentAt: order.shippingConsentAt,
  };
}
