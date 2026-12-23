export const STANDARD_COMMISSION_BPS = 500; // 5%
export const MANAGED_TOTAL_FEE_BPS = 2000; // 20% inclusive of inspection
export const MANAGED_MIN_ESTIMATE_AGOROT = 3000; // ₪30 minimum estimate
export const OPTIONAL_INSPECTION_FEE_AGOROT = 500; // ₪5 optional inspection
export const MERCHANT_MIN_DISCOUNT_PCT = 15; // >= 15% off regular price

export type ListingType = 'sale' | 'donation';
export type ServiceMode = 'self' | 'managed';
export type SellerChannel = 'personal' | 'merchant';

export interface DiscountValidationResult {
  valid: boolean;
  discountPct: number;
  error?: string;
}

/**
 * Computes discount percentage rounded down to the nearest tenth (matching merchant deal validation).
 */
export function computeDiscountPct(
  regularPriceAgorot: number,
  salePriceAgorot: number,
): number {
  if (!Number.isInteger(regularPriceAgorot) || regularPriceAgorot <= 0) return 0;
  if (!Number.isInteger(salePriceAgorot) || salePriceAgorot <= 0) return 0;
  if (salePriceAgorot >= regularPriceAgorot) return 0;
  const diff = regularPriceAgorot - salePriceAgorot;
  return Math.floor((diff * 1000) / regularPriceAgorot) / 10;
}

/**
 * Enforces Q12: shop discounts must be at least 15% off a credible regular price.
 */
export function validateMerchantDiscount(
  regularPriceAgorot: number,
  salePriceAgorot: number,
): DiscountValidationResult {
  if (!Number.isInteger(regularPriceAgorot) || regularPriceAgorot <= 0) {
    return {
      valid: false,
      discountPct: 0,
      error: 'السعر الأصلي في المحل يجب أن يكون أكبر من صفر.',
    };
  }
  if (!Number.isInteger(salePriceAgorot) || salePriceAgorot <= 0) {
    return {
      valid: false,
      discountPct: 0,
      error: 'سعر العرض يجب أن يكون أكبر من صفر.',
    };
  }
  if (salePriceAgorot >= regularPriceAgorot) {
    return {
      valid: false,
      discountPct: 0,
      error: 'سعر العرض يجب أن يكون أقل من السعر الأصلي بنسبة 15% على الأقل.',
    };
  }

  const diff = regularPriceAgorot - salePriceAgorot;
  const discountPct = computeDiscountPct(regularPriceAgorot, salePriceAgorot);
  const meetsMinimum = diff * 100 >= regularPriceAgorot * MERCHANT_MIN_DISCOUNT_PCT;

  if (!meetsMinimum) {
    return {
      valid: false,
      discountPct,
      error: `نسبة الخصم الحالية (\u2066${discountPct}%\u2069) أقل من الحد الأدنى المطلوب لعروض المحلات (\u206615%\u2069).`,
    };
  }

  return {
    valid: true,
    discountPct,
  };
}

export interface ProceedsCalculationInput {
  listingType: ListingType;
  serviceMode: ServiceMode;
  salePriceAgorot: number;
  estimatedValueAgorot?: number | null;
  inboundCostAgorot?: number;
}

export interface ProceedsCalculationResult {
  valid: boolean;
  error?: string;
  grossAgorot: number;
  feeRateBps: number;
  feeAgorot: number;
  inboundCostAgorot: number;
  netProceedsBeforeInboundAgorot: number;
  netProceedsAgorot: number;
}

/**
 * Computes platform fees and expected seller earnings in integer agorot.
 * Managed sales charge 20% total (no extra 5% commission or ₪5 inspection fee).
 * Donations always carry 0 fees and 0 item proceeds.
 */
export function calculateProceeds(input: ProceedsCalculationInput): ProceedsCalculationResult {
  const inbound = Math.max(0, Math.trunc(input.inboundCostAgorot ?? 0));

  if (input.listingType === 'donation') {
    return {
      valid: true,
      grossAgorot: 0,
      feeRateBps: 0,
      feeAgorot: 0,
      inboundCostAgorot: 0,
      netProceedsBeforeInboundAgorot: 0,
      netProceedsAgorot: 0,
    };
  }

  const gross = Math.trunc(input.salePriceAgorot);
  if (!Number.isInteger(gross) || gross <= 0) {
    return {
      valid: false,
      error: 'سعر البيع يجب أن يكون أكبر من صفر.',
      grossAgorot: 0,
      feeRateBps: 0,
      feeAgorot: 0,
      inboundCostAgorot: inbound,
      netProceedsBeforeInboundAgorot: 0,
      netProceedsAgorot: 0,
    };
  }

  if (input.serviceMode === 'managed') {
    const estimate = input.estimatedValueAgorot ?? gross;
    if (!Number.isInteger(estimate) || estimate < MANAGED_MIN_ESTIMATE_AGOROT) {
      return {
        valid: false,
        error: 'الحد الأدنى للقيمة التقديرية في خدمة «خلّيها علينا» هو \u2066₪30\u2069.',
        grossAgorot: gross,
        feeRateBps: MANAGED_TOTAL_FEE_BPS,
        feeAgorot: 0,
        inboundCostAgorot: inbound,
        netProceedsBeforeInboundAgorot: 0,
        netProceedsAgorot: 0,
      };
    }

    const fee = Math.round((gross * MANAGED_TOTAL_FEE_BPS) / 10_000);
    const beforeInbound = gross - fee;
    return {
      valid: true,
      grossAgorot: gross,
      feeRateBps: MANAGED_TOTAL_FEE_BPS,
      feeAgorot: fee,
      inboundCostAgorot: inbound,
      netProceedsBeforeInboundAgorot: beforeInbound,
      netProceedsAgorot: beforeInbound - inbound,
    };
  }

  const fee = Math.round((gross * STANDARD_COMMISSION_BPS) / 10_000);
  const beforeInbound = gross - fee;
  return {
    valid: true,
    grossAgorot: gross,
    feeRateBps: STANDARD_COMMISSION_BPS,
    feeAgorot: fee,
    inboundCostAgorot: inbound,
    netProceedsBeforeInboundAgorot: beforeInbound,
    netProceedsAgorot: beforeInbound - inbound,
  };
}
