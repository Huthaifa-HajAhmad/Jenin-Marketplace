export const CONSOLIDATION_WINDOW_DAYS = 7;
export const COLLECTION_WINDOW_DAYS = 7;
export const COLLECTION_REMINDER_DAYS = [3, 5, 6] as const;
export const DEFAULT_PARCEL_DELIVERY_FEE_AGOROT = 2000; // ₪20 benchmark (not a universal contracted rate)

export type BuyerDelayChoice =
  | 'wait'
  | 'cancel_missing'
  | 'split_delivery'
  | 'collect_available_now';

export function computeConsolidationDeadline(firstArrivalAt: Date): string {
  return new Date(
    firstArrivalAt.getTime() + CONSOLIDATION_WINDOW_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
}

export function computeCollectionDeadline(readyAt: Date): string {
  return new Date(readyAt.getTime() + COLLECTION_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Returns reminder day markers (days 3, 5, 6) that are now due and not yet recorded.
 */
export function computeDueCollectionReminders(
  collectionStartedAt: Date,
  now: Date,
  sentDays: readonly number[],
): number[] {
  const elapsedDays = Math.floor(
    (now.getTime() - collectionStartedAt.getTime()) / (24 * 60 * 60 * 1000),
  );
  return COLLECTION_REMINDER_DAYS.filter(
    (day) => elapsedDays >= day && !sentDays.includes(day),
  );
}

/**
 * Enforces Q40: buyer controls delayed multi-seller orders; any extra delivery charge
 * requires explicit buyer agreement to the exact amount (zero surprise fees).
 */
export function validateDelayChoice(
  choice: BuyerDelayChoice,
  params: {
    consentGiven?: boolean;
    consentedExtraFeeAgorot?: number;
    requiredExtraFeeAgorot: number;
  },
): { ok: true; extraFeeAgorot: number } | { ok: false; error: string } {
  if (choice !== 'split_delivery') {
    return { ok: true, extraFeeAgorot: 0 };
  }

  if (!params.consentGiven) {
    return {
      ok: false,
      error: 'موافقة المشتري الصريحة مطلوبة قبل إضافة أي رسوم شحن إضافية للشحن المنفصل.',
    };
  }

  if (
    params.consentedExtraFeeAgorot === undefined ||
    params.consentedExtraFeeAgorot !== params.requiredExtraFeeAgorot
  ) {
    return {
      ok: false,
      error: 'يجب تأكيد قيمة أجرة الشحن الإضافية المعلنة قبل تقسيم الطلب.',
    };
  }

  return { ok: true, extraFeeAgorot: params.requiredExtraFeeAgorot };
}
