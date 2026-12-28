import {
  calculateProceeds,
  validateMerchantDiscount,
  type ListingType,
  type ProceedsCalculationResult,
  type SellerChannel,
  type ServiceMode,
} from '../pricing/fees';
import { inspectChatMessage } from '../messaging/contact-filter';
import { normalizeArabicSearch } from '../../shared/arabic/normalize';

export const PROHIBITED_CATEGORIES = ['bras', 'swimwear'] as const;
export type ProhibitedCategory = (typeof PROHIBITED_CATEGORIES)[number];

export const ALLOWED_CATEGORIES = [
  'shirts',
  'trousers',
  'dresses',
  'skirts',
  'jackets',
  'abayas',
  'children',
  'shoes',
  'bags',
  'scarves',
  'accessories',
  'socks_sealed',
] as const;

export type AllowedCategory = (typeof ALLOWED_CATEGORIES)[number];
export type AnyCategory = AllowedCategory | ProhibitedCategory;

export const CONDITION_GRADES = [
  'new_with_tags',
  'new_without_tags',
  'worn_once',
  'like_new',
  'excellent',
  'good',
  'fair',
] as const;

export type ConditionGrade = (typeof CONDITION_GRADES)[number];

export const CONDITION_META: Record<ConditionGrade, { ar: string; descriptionAr: string }> = {
  new_with_tags: { ar: 'جديد مع التاغ', descriptionAr: 'غير ملبوسة مع بطاقة السعر الأصلية' },
  new_without_tags: { ar: 'جديد بدون تاغ', descriptionAr: 'غير ملبوسة دون بطاقة السعر' },
  worn_once: { ar: 'لبسة واحدة', descriptionAr: 'ملبوسة في مناسبة واحدة فقط' },
  like_new: { ar: 'كالجديد', descriptionAr: 'بدون علامات استخدام ملحوظة' },
  excellent: { ar: 'ممتاز', descriptionAr: 'علامات استخدام طفيفة جداً' },
  good: { ar: 'جيد', descriptionAr: 'استخدام واضح لكنها بحالة جيدة تماماً' },
  fair: { ar: 'مقبول', descriptionAr: 'آثار استخدام ظاهرة أو عيوب بسيطة مُعلنة' },
};

export const DEFECT_CODES = [
  'stain',
  'tear',
  'fading',
  'missing_button',
  'broken_zipper',
  'alteration',
  'repair',
  'other',
] as const;

export type DefectCode = (typeof DEFECT_CODES)[number];

export const DEFECT_LABELS_AR: Record<DefectCode, string> = {
  stain: 'بقع',
  tear: 'تمزقات',
  fading: 'بهتان اللون',
  missing_button: 'أزرار ناقصة',
  broken_zipper: 'سحّاب تالف',
  alteration: 'تعديل أو تقصير',
  repair: 'ترقيع أو إصلاح',
  other: 'عيوب أخرى',
};

export type MeasurementKey =
  | 'chestWidthCm'
  | 'waistCm'
  | 'inseamCm'
  | 'lengthCm'
  | 'widthCm'
  | 'heightCm'
  | 'shoulderWidthCm'
  | 'sleeveLengthCm'
  | 'hipCm'
  | 'thighCm'
  | 'riseCm'
  | 'hemWidthCm'
  | 'labeledShoeSize'
  | 'insoleLengthCm'
  | 'insoleWidthCm'
  | 'depthCm'
  | 'strapLengthCm';

export interface MeasurementFieldSpec {
  key: MeasurementKey;
  labelAr: string;
  unit: 'cm' | 'size';
  guideAr?: string;
}

export const MEASUREMENT_META: Record<MeasurementKey, MeasurementFieldSpec> = {
  chestWidthCm: {
    key: 'chestWidthCm',
    labelAr: 'عرض الصدر (مفرود)',
    unit: 'cm',
    guideAr: 'قِس المسافة من تحت الإبط إلى الإبط الآخر والقطعة مفرودة.',
  },
  waistCm: {
    key: 'waistCm',
    labelAr: 'عرض الخصر (مفرود)',
    unit: 'cm',
    guideAr: 'قِس عرض الخصر والقطعة مفرودة من الحافة للحافة.',
  },
  inseamCm: { key: 'inseamCm', labelAr: 'الطول الداخلي للساق', unit: 'cm' },
  lengthCm: { key: 'lengthCm', labelAr: 'الطول الكلي', unit: 'cm' },
  widthCm: { key: 'widthCm', labelAr: 'العرض', unit: 'cm' },
  heightCm: { key: 'heightCm', labelAr: 'الارتفاع', unit: 'cm' },
  shoulderWidthCm: { key: 'shoulderWidthCm', labelAr: 'عرض الأكتاف', unit: 'cm' },
  sleeveLengthCm: { key: 'sleeveLengthCm', labelAr: 'طول الكم', unit: 'cm' },
  hipCm: { key: 'hipCm', labelAr: 'عرض الورك', unit: 'cm' },
  thighCm: { key: 'thighCm', labelAr: 'عرض الفخذ', unit: 'cm' },
  riseCm: { key: 'riseCm', labelAr: 'ارتفاع الحجر', unit: 'cm' },
  hemWidthCm: { key: 'hemWidthCm', labelAr: 'عرض الحافة السفلية', unit: 'cm' },
  labeledShoeSize: { key: 'labeledShoeSize', labelAr: 'المقاس المكتوب على الحذاء', unit: 'size' },
  insoleLengthCm: { key: 'insoleLengthCm', labelAr: 'طول النعل الداخلي', unit: 'cm' },
  insoleWidthCm: { key: 'insoleWidthCm', labelAr: 'عرض النعل الداخلي', unit: 'cm' },
  depthCm: { key: 'depthCm', labelAr: 'العمق', unit: 'cm' },
  strapLengthCm: { key: 'strapLengthCm', labelAr: 'طول الحزام', unit: 'cm' },
};

export interface CategorySpec {
  id: AllowedCategory;
  labelAr: string;
  requiredMeasurements: readonly MeasurementKey[];
  optionalMeasurements: readonly MeasurementKey[];
  searchKeywords: readonly string[];
}

export const CATEGORY_SPECS: Record<AllowedCategory, CategorySpec> = {
  shirts: {
    id: 'shirts',
    labelAr: 'قمصان وتيشيرتات',
    requiredMeasurements: ['chestWidthCm', 'lengthCm'],
    optionalMeasurements: ['shoulderWidthCm', 'sleeveLengthCm'],
    searchKeywords: ['قميص', 'تيشيرت', 'تي شيرت', 'بلوزة', 't-shirt'],
  },
  trousers: {
    id: 'trousers',
    labelAr: 'بناطيل وجينز',
    requiredMeasurements: ['waistCm', 'inseamCm'],
    optionalMeasurements: ['hipCm', 'thighCm', 'riseCm'],
    searchKeywords: ['بنطلون', 'بنطال', 'جينز', 'سروال'],
  },
  dresses: {
    id: 'dresses',
    labelAr: 'فساتين',
    requiredMeasurements: ['chestWidthCm', 'waistCm', 'lengthCm'],
    optionalMeasurements: ['hipCm', 'shoulderWidthCm', 'sleeveLengthCm'],
    searchKeywords: ['فستان', 'فستان سهرة', 'فستان عرس', 'فستان زفاف'],
  },
  skirts: {
    id: 'skirts',
    labelAr: 'تنانير',
    requiredMeasurements: ['waistCm', 'lengthCm'],
    optionalMeasurements: ['hipCm', 'hemWidthCm'],
    searchKeywords: ['تنورة', 'جيبة'],
  },
  jackets: {
    id: 'jackets',
    labelAr: 'جاكيتات ومعاطف',
    requiredMeasurements: ['chestWidthCm', 'lengthCm'],
    optionalMeasurements: ['shoulderWidthCm', 'sleeveLengthCm'],
    searchKeywords: ['جاكيت', 'جاكيتة', 'سترة', 'معطف', 'بليزر'],
  },
  abayas: {
    id: 'abayas',
    labelAr: 'عبايات وجلابيب',
    requiredMeasurements: ['lengthCm', 'chestWidthCm'],
    optionalMeasurements: ['sleeveLengthCm', 'shoulderWidthCm'],
    searchKeywords: ['عباية', 'عباءة', 'جلباب'],
  },
  children: {
    id: 'children',
    labelAr: 'ملابس أطفال',
    requiredMeasurements: ['widthCm', 'lengthCm'],
    optionalMeasurements: ['shoulderWidthCm', 'sleeveLengthCm'],
    searchKeywords: ['اطفال', 'ملابس اطفال', 'ولادي', 'بناتي'],
  },
  shoes: {
    id: 'shoes',
    labelAr: 'أحذية',
    requiredMeasurements: ['labeledShoeSize'],
    optionalMeasurements: ['insoleLengthCm', 'insoleWidthCm'],
    searchKeywords: ['حذاء', 'كندرة', 'جزمة', 'شوز', 'بوط'],
  },
  bags: {
    id: 'bags',
    labelAr: 'حقائب',
    requiredMeasurements: ['widthCm', 'heightCm'],
    optionalMeasurements: ['depthCm', 'strapLengthCm'],
    searchKeywords: ['شنطة', 'حقيبة', 'شنتة'],
  },
  scarves: {
    id: 'scarves',
    labelAr: 'شالات وحجابات',
    requiredMeasurements: ['lengthCm', 'widthCm'],
    optionalMeasurements: [],
    searchKeywords: ['شال', 'حجاب', 'طرحة', 'منديل'],
  },
  accessories: {
    id: 'accessories',
    labelAr: 'إكسسوارات',
    requiredMeasurements: [],
    optionalMeasurements: ['lengthCm', 'widthCm'],
    searchKeywords: ['إكسسوارات', 'اكسسوار', 'حزام'],
  },
  socks_sealed: {
    id: 'socks_sealed',
    labelAr: 'جوارب وقطع مغلّفة (جديدة)',
    requiredMeasurements: [],
    optionalMeasurements: ['labeledShoeSize', 'lengthCm'],
    searchKeywords: ['جوارب', 'كلسات', 'داخلي مغلف'],
  },
};

export const SIZE_TYPES = ['letter', 'eu', 'uk', 'us', 'child_age', 'shoe', 'free_size', 'custom'] as const;
export type SizeType = (typeof SIZE_TYPES)[number];

export const SIZE_TYPE_LABELS_AR: Record<SizeType, string> = {
  letter: 'مقاس حرفي (S/M/L)',
  eu: 'مقاس أوروبي (EU)',
  uk: 'مقاس بريطاني (UK)',
  us: 'مقاس أمريكي (US)',
  child_age: 'عمر الطفل',
  shoe: 'مقاس حذاء',
  free_size: 'فري سايز',
  custom: 'مقاس مخصص',
};

export const EDITOR_MODES = ['simple', 'advanced'] as const;
export type EditorMode = (typeof EDITOR_MODES)[number];

export const FULFILLMENT_OPTIONS = ['shop_pickup', 'courier_delivery'] as const;
export type FulfillmentOption = (typeof FULFILLMENT_OPTIONS)[number];

export type ModerationStatus = 'pending_review' | 'active' | 'rejected' | 'archived';
export type ArchiveReason =
  | 'expired'
  | 'admin_report'
  | 'admin_moderation'
  | 'seller_manual'
  | 'seller_withdrawn';

export interface ListingVariantInput {
  sizeLabel: string;
  colorAr: string;
  physicalStock: number;
  variantPriceAgorot?: number | null;
}

export interface ListingCreationInput {
  sellerChannel: SellerChannel;
  editorMode: EditorMode;
  listingType: ListingType;
  serviceMode: ServiceMode;
  category: string;
  titleAr: string;
  descriptionAr: string;
  brand?: string;
  colorAr: string;
  sizeLabel: string;
  sizeType: SizeType;
  condition: ConditionGrade;
  isSealed?: boolean;
  noKnownDefects: boolean;
  defects: DefectCode[];
  defectDetails?: string;
  measurements: Partial<Record<MeasurementKey, number>>;
  priceAgorot: number;
  regularPriceAgorot?: number | null;
  estimatedValueAgorot?: number | null;
  privateMinPriceAgorot?: number | null;
  isNegotiable: boolean;
  fulfillmentOptions: FulfillmentOption[];
  area: string;
  photoIds: string[];
  hasCatalogPhoto?: boolean;
  variants?: ListingVariantInput[];
}

export interface SellerContext {
  userId: string;
  phoneVerified: boolean;
  isAdultConfirmed: boolean;
  isApprovedMerchant: boolean;
  isFlagged: boolean;
  approvedPersonalListingsCount: number;
  approvedMerchantListingsCount: number;
}

export interface ValidatedListingPlan {
  sellerChannel: SellerChannel;
  listingType: ListingType;
  serviceMode: ServiceMode;
  moderationStatus: ModerationStatus;
  expiryDays: 30 | 60;
  expiresAtIso: string;
  discountPct: number | null;
  proceeds: ProceedsCalculationResult;
  normalizedSearchText: string;
}

export function determineInitialModerationStatus(params: {
  sellerChannel: SellerChannel;
  serviceMode: ServiceMode;
  isFlagged: boolean;
  approvedPersonalListingsCount: number;
  approvedMerchantListingsCount: number;
}): ModerationStatus {
  if (params.isFlagged || params.serviceMode === 'managed') {
    return 'pending_review';
  }
  const priorApproved =
    params.sellerChannel === 'merchant'
      ? params.approvedMerchantListingsCount
      : params.approvedPersonalListingsCount;
  return priorApproved < 3 ? 'pending_review' : 'active';
}

export function computeListingExpiryDays(sellerChannel: SellerChannel, listingType: ListingType): 30 | 60 {
  if (sellerChannel === 'merchant' || listingType === 'donation') {
    return 30;
  }
  return 60;
}

export function isAllowedCategory(category: string): category is AllowedCategory {
  return (ALLOWED_CATEGORIES as readonly string[]).includes(category);
}

/**
 * Validates every business & product rule on a listing before persistence.
 * Enforces listing-level channel isolation (Q10, MVP #11) regardless of editorMode.
 */
export function validateListingCreation(
  input: ListingCreationInput,
  seller: SellerContext,
  now = new Date(),
): { ok: true; plan: ValidatedListingPlan } | { ok: false; errors: string[] } {
  const errors: string[] = [];

  if (!seller.phoneVerified || !seller.isAdultConfirmed) {
    errors.push('يجب توثيق رقم الهاتف وتأكيد العمر (18+) قبل نشر أي قطعة.');
  }

  if (input.sellerChannel === 'merchant' && !seller.isApprovedMerchant) {
    errors.push('النشر كعرض محل يتطلب اعتماد حساب التاجر أولاً. يمكنك النشر كحساب شخصي.');
  }

  if ((PROHIBITED_CATEGORIES as readonly string[]).includes(input.category)) {
    errors.push('عذراً، لا يُسمح بنشر حمالات الصدر أو ملابس السباحة على المنصة، بما في ذلك القطع الجديدة والتبرعات.');
  } else if (!isAllowedCategory(input.category)) {
    errors.push('التصنيف المختار غير مدعوم.');
  }

  if (input.category === 'socks_sealed') {
    if (input.condition !== 'new_with_tags' || !input.isSealed) {
      errors.push('الجوارب والملابس الداخلية المسموحة يجب أن تكون جديدة مع التاغ ومغلفة بالكامل.');
    }
  }

  if (!(input.serviceMode === 'managed' && input.listingType === 'sale') && input.photoIds.length < 1) {
    errors.push('يجب رفع صورة حقيقية واحدة على الأقل للقطعة.');
  }

  const publicTextFields: Array<{ labelAr: string; value?: string }> = [
    { labelAr: 'العنوان', value: input.titleAr },
    { labelAr: 'الوصف', value: input.descriptionAr },
    { labelAr: 'تفاصيل العيوب', value: input.defectDetails },
    { labelAr: 'العلامة التجارية', value: input.brand },
    { labelAr: 'المنطقة', value: input.area },
    { labelAr: 'اللون', value: input.colorAr },
    { labelAr: 'المقاس', value: input.sizeLabel },
    ...(input.variants ?? []).flatMap((v, idx) => [
      { labelAr: `مقاس المتغير ${idx + 1}`, value: v.sizeLabel },
      { labelAr: `لون المتغير ${idx + 1}`, value: v.colorAr },
    ]),
  ];
  for (const field of publicTextFields) {
    if (!field.value || !field.value.trim()) continue;
    const contactCheck = inspectChatMessage(field.value);
    if (!contactCheck.allowed) {
      errors.push(
        `لا يُسمح بوضع أرقام هاتف أو روابط أو وسائل تواصل خارجي في حقل (${field.labelAr}).`,
      );
    }
  }

  if (input.noKnownDefects && input.defects.length > 0) {
    errors.push('لا يمكن اختيار "لا توجد عيوب" مع تحديد عيوب في الوقت نفسه.');
  }
  if (!input.noKnownDefects && input.defects.length === 0) {
    errors.push('يرجى تحديد العيوب الظاهرة أو اختيار "لا توجد عيوب".');
  }

  if (input.serviceMode !== 'managed' && isAllowedCategory(input.category)) {
    const spec = CATEGORY_SPECS[input.category];
    for (const key of spec.requiredMeasurements) {
      const value = input.measurements[key];
      if (value === undefined || !Number.isFinite(value) || value <= 0) {
        const meta = MEASUREMENT_META[key];
        errors.push(`القياس المطلوب (${meta.labelAr}) ناقص أو غير صالح.`);
      }
    }
  }

  if (input.fulfillmentOptions.length === 0) {
    errors.push('يرجى اختيار وسيلة تسليم واحدة على الأقل (استلام من المحل أو توصيل).');
  }

  let discountPct: number | null = null;
  let proceeds: ProceedsCalculationResult = calculateProceeds({
    listingType: input.listingType,
    serviceMode: input.serviceMode,
    salePriceAgorot: input.priceAgorot,
    estimatedValueAgorot: input.estimatedValueAgorot,
  });

  if (input.listingType === 'donation') {
    if (input.serviceMode === 'managed') {
      errors.push('التبرعات تُنشر مجاناً بدون عمولة وضمن النشر الذاتي.');
    }
    if (input.priceAgorot !== 0) {
      errors.push('التبرع مجاني ويجب أن يكون السعر 0.');
    }
    proceeds = calculateProceeds({
      listingType: 'donation',
      serviceMode: 'self',
      salePriceAgorot: 0,
    });
  } else {
    if (!proceeds.valid && proceeds.error) {
      errors.push(proceeds.error);
    }

    if (input.sellerChannel === 'merchant') {
      if (input.regularPriceAgorot == null) {
        errors.push('عروض المحلات تتطلب إدخال السعر الأصلي في المحل للتحقق من خصم \u206615%\u2069 على الأقل.');
      } else {
        const discountCheck = validateMerchantDiscount(input.regularPriceAgorot, input.priceAgorot);
        if (!discountCheck.valid && discountCheck.error) {
          errors.push(discountCheck.error);
        } else {
          discountPct = discountCheck.discountPct;
        }
      }
    }
  }

  if (input.variants && input.variants.length > 0) {
    input.variants.forEach((v, idx) => {
      if (!v.sizeLabel.trim() || !v.colorAr.trim()) {
        errors.push(`المقاس واللون مطلوبان في الخيار رقم ${idx + 1}.`);
      }
      if (!Number.isInteger(v.physicalStock) || v.physicalStock < 1) {
        errors.push(`الكمية في الخيار (${v.sizeLabel || idx + 1}) يجب أن تكون 1 على الأقل.`);
      }
      if (input.listingType === 'sale' && v.variantPriceAgorot != null) {
        if (!Number.isInteger(v.variantPriceAgorot) || v.variantPriceAgorot <= 0) {
          errors.push(`سعر الخيار (${v.sizeLabel}) يجب أن يكون أكبر من صفر.`);
        } else if (input.sellerChannel === 'merchant' && input.regularPriceAgorot != null) {
          const variantDiscount = validateMerchantDiscount(input.regularPriceAgorot, v.variantPriceAgorot);
          if (!variantDiscount.valid && variantDiscount.error) {
            errors.push(`الخيار (${v.sizeLabel}): ${variantDiscount.error}`);
          }
        }
      }
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const expiryDays = computeListingExpiryDays(input.sellerChannel, input.listingType);
  const expiresAt = new Date(now.getTime() + expiryDays * 24 * 60 * 60 * 1000);
  const moderationStatus = determineInitialModerationStatus({
    sellerChannel: input.sellerChannel,
    serviceMode: input.serviceMode,
    isFlagged: seller.isFlagged,
    approvedPersonalListingsCount: seller.approvedPersonalListingsCount,
    approvedMerchantListingsCount: seller.approvedMerchantListingsCount,
  });

  const categoryKeywords = isAllowedCategory(input.category)
    ? CATEGORY_SPECS[input.category].searchKeywords.join(' ')
    : '';
  const conditionAr = CONDITION_META[input.condition].ar;
  const variantParts = (input.variants ?? []).flatMap((v) => [v.sizeLabel, v.colorAr]);
  const searchParts = [
    input.titleAr,
    input.descriptionAr,
    input.brand ?? '',
    input.colorAr,
    input.sizeLabel,
    ...variantParts,
    input.area,
    conditionAr,
    categoryKeywords,
  ];

  return {
    ok: true,
    plan: {
      sellerChannel: input.sellerChannel,
      listingType: input.listingType,
      serviceMode: input.serviceMode,
      moderationStatus,
      expiryDays,
      expiresAtIso: expiresAt.toISOString(),
      discountPct,
      proceeds,
      normalizedSearchText: normalizeArabicSearch(searchParts.join(' ')),
    },
  };
}

export interface SellerIdentityRecord {
  id: string;
  aliasName: string;
  shopName: string | null;
  area: string;
  isApprovedMerchant: boolean;
  completedSalesCount: number;
  activeListingsCount: number;
}

export interface PublicSellerSummary {
  id: string;
  displayName: string;
  area: string;
  sellerChannel: SellerChannel;
  isVerifiedMerchant: boolean;
  completedSalesCount: number;
  activeListingsCount: number;
}

/**
 * Strips phone, real name, proof notes, and donation activity from public profiles.
 */
export function toPublicSellerSummary(
  user: SellerIdentityRecord,
  channel: SellerChannel,
): PublicSellerSummary {
  const isMerchantListing = channel === 'merchant' && user.isApprovedMerchant;
  return {
    id: user.id,
    displayName: isMerchantListing && user.shopName ? user.shopName : user.aliasName,
    area: user.area,
    sellerChannel: channel,
    isVerifiedMerchant: isMerchantListing,
    completedSalesCount: user.completedSalesCount,
    activeListingsCount: user.activeListingsCount,
  };
}
