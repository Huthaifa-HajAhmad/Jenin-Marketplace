import type { SellerChannel } from '../pricing/fees';

export const CHECKOUT_HOLD_MINUTES = 10;
export const OFFER_EXPIRY_HOURS = 24;
export const DEFAULT_INSPECTION_DECISION_HOURS = 24;
export const DEFAULT_ACCEPTED_OFFER_CHECKOUT_HOURS = 12;

export const MERCHANT_CONFIRM_HOURS = 12;
export const MERCHANT_READY_HOURS = 48;
export const INDIVIDUAL_CONFIRM_HOURS = 24;
export const INDIVIDUAL_READY_HOURS = 72;

export type InspectionFinding = 'match' | 'disclosed_flaw' | 'material_mismatch';

/**
 * Available stock is derived from physical stock minus active reservations;
 * expiring holds must never increment physicalStock.
 */
export function computeAvailableStock(physicalStock: number, activeReservedQty: number): number {
  return Math.max(0, Math.trunc(physicalStock) - Math.max(0, Math.trunc(activeReservedQty)));
}

/**
 * Checks whether an offline shop sale ("تم البيع خارج التطبيق") can reduce
 * unreserved physical stock without colliding with active reservations or orders.
 */
export function canRecordOutsideSale(
  physicalStock: number,
  activeReservedQty: number,
  soldQty: number,
): { ok: boolean; error?: string } {
  if (!Number.isInteger(soldQty) || soldQty <= 0) {
    return { ok: false, error: 'الكمية المباعة يجب أن تكون عدداً صحيحاً موجباً.' };
  }
  const available = computeAvailableStock(physicalStock, activeReservedQty);
  if (soldQty > available) {
    return {
      ok: false,
      error:
        activeReservedQty > 0
          ? 'لا يمكن خصم هذه الكمية لأنها محجوزة حالياً لطلب شراء أو فحص قائم.'
          : 'الكمية المطلوب خصمها تتجاوز المخزون الفعلي المتاح.',
    };
  }
  return { ok: true };
}

/**
 * Q24: Material misdescription shifts the ₪5 inspection fee to the seller;
 * match or disclosed flaws remain chargeable to the requester.
 */
export function determineInspectionFeePayer(finding: InspectionFinding): 'requester' | 'seller' {
  return finding === 'material_mismatch' ? 'seller' : 'requester';
}

/**
 * Q30: Merchants confirm within 12h and prepare within 48h; individuals 24h / 72h.
 */
export function computeSellerOrderDeadlines(
  sellerChannel: SellerChannel,
  placedAt: Date,
): { confirmByIso: string; readyByIso: string } {
  const confirmHours = sellerChannel === 'merchant' ? MERCHANT_CONFIRM_HOURS : INDIVIDUAL_CONFIRM_HOURS;
  const readyHours = sellerChannel === 'merchant' ? MERCHANT_READY_HOURS : INDIVIDUAL_READY_HOURS;
  const confirmByIso = new Date(placedAt.getTime() + confirmHours * 60 * 60 * 1000).toISOString();
  const readyByIso = new Date(placedAt.getTime() + readyHours * 60 * 60 * 1000).toISOString();
  return { confirmByIso, readyByIso };
}
