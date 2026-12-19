import { describe, expect, it } from 'vitest';
import {
  canRecordOutsideSale,
  computeAvailableStock,
  computeSellerOrderDeadlines,
  determineInspectionFeePayer,
} from '../../src/domain/inventory/rules';
import { inspectChatMessage } from '../../src/domain/messaging/contact-filter';

describe('Restricted chat contact filter', () => {
  it('blocks phone numbers, disguised digits, URLs, emails, handles, and off-platform apps', () => {
    expect(inspectChatMessage('+970599123456').allowed).toBe(false);
    expect(inspectChatMessage('+972 52-123-4567').allowed).toBe(false);
    expect(inspectChatMessage('٠٥٩٩ ١٢٣ ٤٥٦').allowed).toBe(false);
    expect(inspectChatMessage('تواصل معي 0 5 9 9 - 1 2 3 4 5 6').allowed).toBe(false);
    expect(inspectChatMessage('https://wa.me/970599123456').allowed).toBe(false);
    expect(inspectChatMessage('راسلني واتساب').allowed).toBe(false);
    expect(inspectChatMessage('حسابي @jenin_shop').allowed).toBe(false);
    expect(inspectChatMessage('buyer@example.com').allowed).toBe(false);
  });

  it('preserves ordinary garment measurements, sizes, and prices', () => {
    expect(inspectChatMessage('طول ١٠٥ سم وعرض الصدر ٥٢ سم')).toEqual({ allowed: true });
    expect(inspectChatMessage('السعر ١٧٠ شيكل مع التوصيل؟')).toEqual({ allowed: true });
    expect(inspectChatMessage('مقاس 40 أو 42 أوروبي؟')).toEqual({ allowed: true });
    expect(inspectChatMessage('عرض الخصر 39 سم والطول الداخلي 76 سم')).toEqual({ allowed: true });
  });
});

describe('Inventory math, inspection fee responsibility, and order clocks', () => {
  it('calculates available stock and blocks outside sales against reserved units', () => {
    expect(computeAvailableStock(2, 1)).toBe(1);
    expect(canRecordOutsideSale(2, 1, 1)).toEqual({ ok: true });
    expect(canRecordOutsideSale(2, 1, 2).ok).toBe(false);
    expect(canRecordOutsideSale(1, 1, 1).ok).toBe(false);
  });

  it('assigns ₪5 inspection fee to seller only on material_mismatch', () => {
    expect(determineInspectionFeePayer('match')).toBe('requester');
    expect(determineInspectionFeePayer('disclosed_flaw')).toBe('requester');
    expect(determineInspectionFeePayer('material_mismatch')).toBe('seller');
  });

  it('computes 12/48h deadlines for merchants and 24/72h for individuals', () => {
    const t0 = new Date('2026-12-17T10:00:00.000Z');
    const merchant = computeSellerOrderDeadlines('merchant', t0);
    expect(merchant.confirmByIso).toBe('2026-12-17T22:00:00.000Z');
    expect(merchant.readyByIso).toBe('2026-12-19T10:00:00.000Z');

    const personal = computeSellerOrderDeadlines('personal', t0);
    expect(personal.confirmByIso).toBe('2026-12-18T10:00:00.000Z');
    expect(personal.readyByIso).toBe('2026-12-20T10:00:00.000Z');
  });
});
