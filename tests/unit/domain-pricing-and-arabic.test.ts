import { describe, expect, it } from 'vitest';
import {
  validateListingCreation,
  type ListingCreationInput,
  type SellerContext,
} from '../../src/domain/listings/rules';
import { calculateProceeds, validateMerchantDiscount } from '../../src/domain/pricing/fees';
import {
  expandSearchGroups,
  formatShekels,
  isSamePalestinePhone,
  matchesArabicTown,
  normalizeArabicSearch,
  normalizeDigits,
  palestinePhoneVariants,
  parsePalestinePhone,
  parseShekelsToAgorot,
} from '../../src/shared/arabic/normalize';

describe('Arabic normalization, digits, and Palestinian phone parsing', () => {
  it('normalizes Arabic-Indic and Persian digits and shekel values', () => {
    expect(normalizeDigits('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789');
    expect(normalizeDigits('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789');
    expect(parseShekelsToAgorot('١٦١٫٥٠')).toBe(16150);
    expect(parseShekelsToAgorot('₪170')).toBe(17000);
    expect(formatShekels(16150)).toBe('₪161.50');
    expect(formatShekels(20000)).toBe('₪200');
  });

  it('expands Arabic clothing synonyms accurately', () => {
    const trousersGroups = expandSearchGroups('بنطال');
    expect(trousersGroups).toHaveLength(1);
    expect(trousersGroups[0]).toContain('بنطلون');
    expect(trousersGroups[0]).toContain('سروال');
    expect(trousersGroups[0]).not.toContain('جينز');

    const tshirtGroups = expandSearchGroups('تي شيرت أزرق');
    expect(tshirtGroups).toHaveLength(2);
    expect(tshirtGroups[0]).toContain('تيشيرت');
    expect(tshirtGroups[0]).toContain('tshirt');
    expect(tshirtGroups[1]).toEqual(['ازرق']);

    const weddingGroups = expandSearchGroups('فستان عرس');
    expect(weddingGroups[0]).toContain('فستان زفاف');
    expect(weddingGroups[0]).not.toContain('فستان');
    expect(weddingGroups[0]).not.toContain('فستان سهرة');

    expect(normalizeArabicSearch('أحمدُ — جَاكِيتَةٌ')).toBe('احمد جاكيته');
  });

  it('matches Arabic towns after normalization and only on word boundaries', () => {
    expect(matchesArabicTown('جنين', 'جنين')).toBe(true);
    expect(matchesArabicTown('جنين - وسط البلد', 'جنين')).toBe(true);
    expect(matchesArabicTown('قباطية', 'قباطيه')).toBe(true);
    expect(matchesArabicTown('قباطية - الشارع الرئيسي', 'قباطيه')).toBe(true);
    expect(matchesArabicTown('جنينية', 'جنين')).toBe(false);
    expect(matchesArabicTown('يعبد', 'جنين')).toBe(false);
    expect(matchesArabicTown('جنين', '   ')).toBe(true);
  });

  it('accepts +970, +972, local 059/056 and Arabic digits while rejecting invalid numbers', () => {
    expect(parsePalestinePhone('+970599123456')?.e164).toBe('+970599123456');
    expect(parsePalestinePhone('00972521234567')?.e164).toBe('+972521234567');
    expect(parsePalestinePhone('٠٥٩-٩١٢-٣٤٥٦')?.e164).toBe('+970599123456');
    expect(parsePalestinePhone('0568123456')?.e164).toBe('+970568123456');
    expect(parsePalestinePhone('599123456')?.e164).toBe('+970599123456');
    expect(parsePalestinePhone('568123456')?.e164).toBe('+970568123456');
    expect(parsePalestinePhone('521234567')?.e164).toBe('+972521234567');
    expect(parsePalestinePhone('0511234567')?.e164).toBe('+972511234567');
    expect(parsePalestinePhone('0571234567')?.e164).toBe('+972571234567');
    expect(parsePalestinePhone('\u061C+970 59 123 4567')?.e164).toBe('+970591234567');
    expect(parsePalestinePhone('\u200B059\uFEFF1234567')?.e164).toBe('+970591234567');
    expect(parsePalestinePhone('+970\u201159\u2011123\u20114567')?.e164).toBe('+970591234567');
    expect(parsePalestinePhone('059/123\u20134567')?.e164).toBe('+970591234567');
    expect(parsePalestinePhone('\uFF0B970591234567')?.e164).toBe('+970591234567');
    expect(parsePalestinePhone('970591234567+')?.e164).toBe('+970591234567');
    expect(palestinePhoneVariants('0521234567')).toEqual(['+972521234567', '+970521234567']);
    expect(isSamePalestinePhone('+970521234567', '0521234567')).toBe(true);
    expect(parsePalestinePhone('059123456')).toBeNull();
    expect(parsePalestinePhone('12345')).toBeNull();
    expect(parsePalestinePhone('+14155551234')).toBeNull();
  });
});

describe('Pricing, discount validation, and proceeds calculation', () => {
  it('enforces >= 15% merchant discount (MVP check #2)', () => {
    const pass = validateMerchantDiscount(20000, 17000);
    expect(pass.valid).toBe(true);
    expect(pass.discountPct).toBe(15);

    const fail = validateMerchantDiscount(20000, 18000);
    expect(fail.valid).toBe(false);
    expect(fail.discountPct).toBe(10);
  });

  it('calculates standard 5%, managed 20% inclusive without double charging, and 0% donations', () => {
    const standard = calculateProceeds({
      listingType: 'sale',
      serviceMode: 'self',
      salePriceAgorot: 17000,
    });
    expect(standard.valid).toBe(true);
    expect(standard.feeAgorot).toBe(850);
    expect(standard.netProceedsBeforeInboundAgorot).toBe(16150);

    const managed = calculateProceeds({
      listingType: 'sale',
      serviceMode: 'managed',
      salePriceAgorot: 10000,
      estimatedValueAgorot: 10000,
    });
    expect(managed.valid).toBe(true);
    expect(managed.feeAgorot).toBe(2000);
    expect(managed.netProceedsBeforeInboundAgorot).toBe(8000);

    const belowFloor = calculateProceeds({
      listingType: 'sale',
      serviceMode: 'managed',
      salePriceAgorot: 2900,
      estimatedValueAgorot: 2900,
    });
    expect(belowFloor.valid).toBe(false);

    const donation = calculateProceeds({
      listingType: 'donation',
      serviceMode: 'self',
      salePriceAgorot: 0,
    });
    expect(donation.valid).toBe(true);
    expect(donation.feeAgorot).toBe(0);
    expect(donation.netProceedsAgorot).toBe(0);
  });
});

describe('Listing validation rules (Q10, Q32-Q35, Q44, Q49, MVP #11)', () => {
  const verifiedSeller: SellerContext = {
    userId: 'usr_1',
    phoneVerified: true,
    isAdultConfirmed: true,
    isApprovedMerchant: true,
    isFlagged: false,
    approvedPersonalListingsCount: 3,
    approvedMerchantListingsCount: 3,
  };

  const baseInput: ListingCreationInput = {
    sellerChannel: 'personal',
    editorMode: 'simple',
    listingType: 'sale',
    serviceMode: 'self',
    category: 'jackets',
    titleAr: 'جاكيت شتوي دافئ',
    descriptionAr: 'جاكيت مبطن نظيف ومريح للاستعمال اليومي.',
    colorAr: 'كحلي',
    sizeLabel: 'L',
    sizeType: 'letter',
    condition: 'worn_once',
    noKnownDefects: true,
    defects: [],
    measurements: { chestWidthCm: 54, lengthCm: 68 },
    priceAgorot: 9500,
    isNegotiable: false,
    fulfillmentOptions: ['shop_pickup'],
    area: 'جنين',
    photoIds: ['pho_1'],
  };

  it('rejects prohibited bras and swimwear even as new or donation', () => {
    const resBras = validateListingCreation(
      { ...baseInput, category: 'bras', listingType: 'donation', priceAgorot: 0 },
      verifiedSeller,
    );
    expect(resBras.ok).toBe(false);

    const resSwim = validateListingCreation(
      { ...baseInput, category: 'swimwear', condition: 'new_with_tags' },
      verifiedSeller,
    );
    expect(resSwim.ok).toBe(false);
  });

  it('requires sealed + new_with_tags for socks_sealed and required cm measurements per category', () => {
    const unsealedSocks = validateListingCreation(
      { ...baseInput, category: 'socks_sealed', condition: 'new_with_tags', isSealed: false },
      verifiedSeller,
    );
    expect(unsealedSocks.ok).toBe(false);

    const missingDressMeasure = validateListingCreation(
      { ...baseInput, category: 'dresses', measurements: { chestWidthCm: 45 } },
      verifiedSeller,
    );
    expect(missingDressMeasure.ok).toBe(false);
  });

  it('separates shop owner personal items from merchant rules even in simple editor mode (MVP #11)', () => {
    const now = new Date('2026-12-17T10:00:00.000Z');
    const personalItem = validateListingCreation(
      { ...baseInput, sellerChannel: 'personal', editorMode: 'simple' },
      verifiedSeller,
      now,
    );
    expect(personalItem.ok).toBe(true);
    if (personalItem.ok) {
      expect(personalItem.plan.expiryDays).toBe(60);
      expect(personalItem.plan.moderationStatus).toBe('active');
    }

    const badMerchantInSimple = validateListingCreation(
      {
        ...baseInput,
        sellerChannel: 'merchant',
        editorMode: 'simple',
        regularPriceAgorot: 20000,
        priceAgorot: 18500,
      },
      verifiedSeller,
      now,
    );
    expect(badMerchantInSimple.ok).toBe(false);

    const validMerchant = validateListingCreation(
      {
        ...baseInput,
        sellerChannel: 'merchant',
        editorMode: 'simple',
        regularPriceAgorot: 20000,
        priceAgorot: 17000,
      },
      verifiedSeller,
      now,
    );
    expect(validMerchant.ok).toBe(true);
    if (validMerchant.ok) {
      expect(validMerchant.plan.expiryDays).toBe(30);
      expect(validMerchant.plan.proceeds.netProceedsBeforeInboundAgorot).toBe(16150);
    }
  });

  it('rejects phone numbers, WhatsApp links, and social handles across public listing fields while allowing cm measurements', () => {
    const blockedCases: Array<Partial<ListingCreationInput>> = [
      { titleAr: 'جاكيت نظيف تواصل 0599123456' },
      { descriptionAr: 'للتفاصيل راسلني wa.me/970599123456' },
      { area: 'جنين انستغرام @jenin_shop' },
      { brand: 'زارا تواصل ٠٥٩٩١٢٣٤٥٦' },
      { noKnownDefects: false, defects: ['stain'], defectDetails: 'بقعة بسيطة راجع واتس 0568123456' },
    ];
    for (const override of blockedCases) {
      const res = validateListingCreation({ ...baseInput, ...override }, verifiedSeller);
      expect(res.ok).toBe(false);
    }

    const numericAllowed = validateListingCreation(
      {
        ...baseInput,
        titleAr: 'جاكيت قياس 54 سم بسعر 95 شيكل',
        descriptionAr: 'الطول 68 سم والعرض 54 سم ونظيف جداً',
        brand: 'Nike 2026',
        noKnownDefects: false,
        defects: ['missing_button'],
        defectDetails: 'زر 1 مفقود مقاس 2 سم فقط',
      },
      verifiedSeller,
    );
    expect(numericAllowed.ok).toBe(true);
  });
});

it('validates price grouping before removing separators', () => {
  expect(parseShekelsToAgorot('١٬٢٣٤٬٥٦٧٫٨٩')).toBe(123456789);
  expect(parseShekelsToAgorot('₪ 1,000.25')).toBe(100025);
  for (const bad of ['٩٥٬٥٠', '1,23', '١٬٬٠٠٠', '١٬٠٠٠,٠٠٠', '1٫2٬000', '٬١٠٠', '١٠٠٬']) {
    expect(parseShekelsToAgorot(bad), bad).toBeNull();
  }
});
