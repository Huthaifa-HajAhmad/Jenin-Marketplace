import { isRefundRemedy, type DisputeRemedy } from '@domain/disputes/rules';
import { parseShekelsToAgorot } from '@shared/arabic/normalize';

export type ParsedDisputeAmountResult =
  | { ok: true; amountAgorot: number | undefined }
  | { ok: false; error: string };

/**
 * Parses a decimal shekel input for a dispute refund remedy using parseShekelsToAgorot.
 * Rejects empty or invalid partial_refund amounts (never defaults to full) and rejects
 * any invalid non-empty amount input on refund remedies.
 */
export function parseDisputeRefundAmountInput(
  remedy: DisputeRemedy,
  rawInput: string,
): ParsedDisputeAmountResult {
  if (!isRefundRemedy(remedy)) {
    return { ok: true, amountAgorot: undefined };
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    if (remedy === 'partial_refund') {
      return {
        ok: false,
        error: 'يرجى إدخال مبلغ الاسترداد الجزئي بالشيكل (لا يمكن تركه فارغاً).',
      };
    }
    return { ok: true, amountAgorot: undefined };
  }

  const agorot = parseShekelsToAgorot(trimmed);
  if (agorot === null || agorot <= 0) {
    return {
      ok: false,
      error: 'مبلغ الاسترداد غير صالح. أدخل رقماً موجباً بالشيكل (مثال: 45.5).',
    };
  }

  return { ok: true, amountAgorot: agorot };
}
