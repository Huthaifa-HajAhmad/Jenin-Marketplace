import { z } from 'zod';
import { wholeNumber } from './zod3-behaviour';
import {
  CONDITION_GRADES,
  DEFECT_CODES,
  EDITOR_MODES,
  FULFILLMENT_OPTIONS,
  SIZE_TYPES,
  type MeasurementKey,
} from '../../domain/listings/rules';
import { ORDER_CLOSE_CAUSES } from '../../domain/orders/closing';
import { normalizeDigits } from '../arabic/normalize';

export const CATALOG_SORTS = ['newest', 'price_asc', 'price_desc'] as const;
export type CatalogSort = (typeof CATALOG_SORTS)[number];
export const catalogSortSchema = z.enum(CATALOG_SORTS);

export const requestOtpSchema = z.object({
  phone: z.string().min(6, 'أدخل رقم هاتف صالح').max(64, 'أدخل رقم هاتف صالح'),
});

export const verifyOtpSchema = z.object({
  phone: z.string().min(6).max(64, 'أدخل رقم هاتف صالح'),
  code: z
    .string()
    .transform((v) => normalizeDigits(v).trim())
    .pipe(z.string().regex(/^\d{6}$/, 'رمز التحقق يجب أن يتكون من 6 أرقام')),
  aliasName: z.string().trim().min(2).max(40).optional(),
  area: z.string().trim().min(2).max(40).optional(),
  /** Optional: a new account may sign in first and answer the age question in the profile step. */
  isAdultConfirmed: z.boolean().optional(),
  linkPendingGoogle: z.boolean().optional(),
  linkPendingGoogleConfirmation: z.string().min(1).max(128).optional(),
});

export const merchantApplicationSchema = z.object({
  shopName: z.string().trim().min(2, 'اسم المحل على المنصة مطلوب').max(60),
  area: z.string().trim().min(2, 'منطقة المحل مطلوبة').max(40),
  proofNote: z.string().trim().min(5, 'يرجى كتابة نبذة أو دليل ملكية المحل').max(400),
});

const measurementsSchema = z
  .object({
    chestWidthCm: z.number().positive().max(300).optional(),
    waistCm: z.number().positive().max(300).optional(),
    inseamCm: z.number().positive().max(200).optional(),
    lengthCm: z.number().positive().max(300).optional(),
    widthCm: z.number().positive().max(300).optional(),
    heightCm: z.number().positive().max(300).optional(),
    shoulderWidthCm: z.number().positive().max(200).optional(),
    sleeveLengthCm: z.number().positive().max(200).optional(),
    hipCm: z.number().positive().max(300).optional(),
    thighCm: z.number().positive().max(200).optional(),
    riseCm: z.number().positive().max(150).optional(),
    hemWidthCm: z.number().positive().max(300).optional(),
    labeledShoeSize: z.number().positive().max(70).optional(),
    insoleLengthCm: z.number().positive().max(50).optional(),
    insoleWidthCm: z.number().positive().max(30).optional(),
    depthCm: z.number().positive().max(150).optional(),
    strapLengthCm: z.number().positive().max(300).optional(),
  }) satisfies z.ZodType<Partial<Record<MeasurementKey, number>>>;

export const listingVariantInputSchema = z.object({
  sizeLabel: z.string().trim().min(1).max(30),
  colorAr: z.string().trim().min(1).max(40),
  physicalStock: wholeNumber().min(1).max(999),
  variantPriceAgorot: wholeNumber().positive().max(10_000_000).nullable().optional(),
});

export const createListingSchema = z.object({
  sellerChannel: z.enum(['personal', 'merchant']).default('personal'),
  editorMode: z.enum(EDITOR_MODES).default('simple'),
  listingType: z.enum(['sale', 'donation']).default('sale'),
  serviceMode: z.enum(['self', 'managed']).default('self'),
  category: z.string().trim().min(1),
  titleAr: z.string().trim().min(3, 'العنوان قصير جداً').max(120),
  descriptionAr: z.string().trim().min(5, 'الوصف قصير جداً').max(2000),
  brand: z.string().trim().max(60).optional(),
  colorAr: z.string().trim().min(2, 'يرجى كتابة اللون').max(40),
  sizeLabel: z.string().trim().min(1, 'يرجى كتابة المقاس').max(30),
  sizeType: z.enum(SIZE_TYPES).default('letter'),
  condition: z.enum(CONDITION_GRADES),
  isSealed: z.boolean().optional(),
  noKnownDefects: z.boolean(),
  defects: z.array(z.enum(DEFECT_CODES)).max(DEFECT_CODES.length).default([]),
  defectDetails: z.string().trim().max(400).optional(),
  measurements: measurementsSchema.default({}),
  priceAgorot: wholeNumber().min(0).max(10_000_000),
  regularPriceAgorot: wholeNumber().positive().max(10_000_000).nullable().optional(),
  estimatedValueAgorot: wholeNumber().positive().max(10_000_000).nullable().optional(),
  privateMinPriceAgorot: wholeNumber().positive().max(10_000_000).nullable().optional(),
  isNegotiable: z.boolean().default(false),
  fulfillmentOptions: z.array(z.enum(FULFILLMENT_OPTIONS)).min(1).max(FULFILLMENT_OPTIONS.length),
  area: z.string().trim().min(2).max(40).default('جنين'),
  photoIds: z.array(z.string().min(1)).max(8).default([]),
  hasCatalogPhoto: z.boolean().optional(),
  variants: z.array(listingVariantInputSchema).max(30).optional(),
}).superRefine((data, ctx) => {
  if (!(data.serviceMode === 'managed' && data.listingType === 'sale') && data.photoIds.length < 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['photoIds'],
      message: 'أضف صورة واحدة حقيقية على الأقل',
    });
  }
});

export const updateListingSchema = z.object({
  titleAr: z.string().trim().min(3, 'العنوان قصير جداً').max(120).optional(),
  descriptionAr: z.string().trim().min(5, 'الوصف قصير جداً').max(2000).optional(),
  priceAgorot: wholeNumber().positive().max(10_000_000).optional(),
  originalPriceAgorot: wholeNumber().positive().max(10_000_000).nullable().optional(),
  physicalStock: wholeNumber().min(0).max(999).optional(),
  brand: z.string().trim().max(60).nullable().optional(),
  colorAr: z.string().trim().min(2, 'يرجى كتابة اللون').max(40).optional(),
  sizeLabel: z.string().trim().min(1, 'يرجى كتابة المقاس').max(30).optional(),
  condition: z.enum(CONDITION_GRADES).optional(),
  noKnownDefects: z.boolean().optional(),
  defects: z.array(z.enum(DEFECT_CODES)).max(DEFECT_CODES.length).optional(),
  measurements: measurementsSchema.optional(),
  flawSummaryAr: z.string().trim().max(400).nullable().optional(),
  fulfillmentOptions: z.array(z.enum(FULFILLMENT_OPTIONS)).min(1).max(FULFILLMENT_OPTIONS.length).optional(),
});

export const listingReportSchema = z.object({
  reason: z.enum([
    'inflated_reference_price',
    'suspected_counterfeit',
    'prohibited_item',
    'contact_sharing',
    'misleading_condition',
    'other',
  ]),
  details: z.string().trim().min(5, 'يرجى توضيح سبب البلاغ').max(500),
});

export const moderationDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().max(400).optional(),
  markInspected: z.boolean().optional(),
});

export const merchantDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().max(400).optional(),
});

export const reportResolveSchema = z.object({
  resolution: z.enum(['dismissed', 'action_taken']),
  note: z.string().trim().min(2).max(400),
  archiveListing: z.boolean().optional(),
  flagSeller: z.boolean().optional(),
});

export const outsideSaleSchema = z.object({
  quantity: wholeNumber().min(1).max(999).default(1),
});

export const renewListingSchema = z.object({
  confirmStockAvailable: z.boolean().refine((v) => v === true, {
    message: 'يجب تأكيد توفر القطعة فعلياً قبل التجديد.',
  }),
});

export const requestInspectionSchema = z.object({
  variantId: z.string().min(1),
});

export const submitInspectionReportSchema = z.object({
  finding: z.enum(['match', 'disclosed_flaw', 'material_mismatch']),
  reportNotes: z.string().trim().min(3, 'ملاحظات الفحص مطلوبة').max(1000),
});

export const decideInspectionSchema = z.object({
  action: z.enum(['proceed_to_checkout', 'decline']),
  fulfillmentMethod: z.enum(['shop_pickup', 'hub_delivery', 'direct_courier']).default('shop_pickup'),
});

export const sendMessageSchema = z.object({
  threadId: z.string().min(1).optional(),
  kind: z.enum(['structured', 'text']).default('text'),
  bodyAr: z.string().trim().min(1).max(1000),
});

export const createOfferSchema = z.object({
  variantId: z.string().min(1),
  offeredPriceAgorot: wholeNumber().positive().max(10_000_000),
});

export const respondOfferSchema = z
  .object({
    action: z.enum(['accept', 'reject', 'counter']),
    counterPriceAgorot: wholeNumber().positive().max(10_000_000).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.action === 'counter' && data.counterPriceAgorot === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['counterPriceAgorot'],
        message: 'يرجى إدخال السعر المقترح عند إرسال عرض مضاد.',
      });
    }
  });

export const addToCartSchema = z.object({
  listingId: z.string().min(1),
  variantId: z.string().min(1),
  quantity: wholeNumber().min(1).max(50).default(1),
  offerId: z.string().min(1).optional(),
});

export const startCheckoutSchema = z.object({
  fulfillmentMethod: z.enum(['shop_pickup', 'hub_delivery', 'direct_courier']).default('shop_pickup'),
  expectedItemsAgorot: wholeNumber().min(0).optional(),
  expectedDeliveryFeeAgorot: wholeNumber().min(0).optional(),
  items: z
    .array(
      z.object({
        listingId: z.string().min(1),
        variantId: z.string().min(1),
        quantity: wholeNumber().min(1).max(50),
        offerId: z.string().min(1).optional(),
      }),
    )
    .min(1)
    .max(50)
    .optional(),
});

export const cancelOrderSchema = z.object({
  reason: z.string().trim().min(3).max(400),
});

/** One page of the staff order list. Without `state` it covers every order. */
export const adminOrdersQuerySchema = z.object({
  state: z.enum(['open', 'finished']).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type AdminOrdersQuery = z.output<typeof adminOrdersQuerySchema>;

export const closeOrderSchema = z.object({ cause: z.enum(ORDER_CLOSE_CAUSES) });

export const managedIntakeSchema = z.object({
  estimatedValueAgorot: wholeNumber().positive().max(10_000_000).optional(),
  note: z.string().trim().max(400).optional(),
  photoIds: z.array(z.string().min(1)).max(8).optional(),
  measurements: measurementsSchema.optional(),
});

export const handoverOrderSchema = z.object({
  custodian: z.enum(['shop', 'courier']).default('shop'),
  actualCollectedAgorot: wholeNumber().min(0).max(50_000_000),
  deliveryFeeAgorot: wholeNumber().min(0).max(1_000_000).default(0),
  inboundCostAgorot: wholeNumber().min(0).max(1_000_000).default(0),
  receiptRef: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(400).optional(),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});

export const collectInspectionFeeSchema = z.object({
  actualCollectedAgorot: wholeNumber().positive().max(1_000_000),
  custodian: z.enum(['shop', 'courier']).default('shop'),
  receiptRef: z.string().trim().max(80).optional(),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});

export const delayChoiceSchema = z.object({
  choice: z.enum(['wait', 'cancel_missing', 'split_delivery', 'collect_available_now']),
  consentGiven: z.boolean().optional(),
  consentedExtraFeeAgorot: wholeNumber().min(0).max(1_000_000).optional(),
});

export const extendCollectionSchema = z.object({
  extraDays: wholeNumber().min(1).max(14),
  reason: z.string().trim().min(3).max(400),
});

export const disputeHoldSchema = z.object({
  reason: z.string().trim().min(3).max(400),
});

export const fullRefundSchema = z.object({
  receiptRef: z.string().trim().min(1).max(80).optional(),
  reason: z.string().trim().min(3).max(400),
  actualRefundedAgorot: wholeNumber().min(0).max(50_000_000).optional(),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});

export const payoutMethodSchema = z.object({
  payoutMethod: z.enum(['cash_shop', 'bank_transfer']),
  bankName: z.string().trim().max(80).nullable().optional(),
  bankIban: z.string().trim().max(40).nullable().optional(),
  bankHolderName: z.string().trim().max(80).nullable().optional(),
});

export const runWeeklySettlementSchema = z.object({
  sellerId: z.string().min(1),
});

export const markSettlementPaidSchema = z.object({
  receiptRef: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(400).optional(),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});

export interface NavCountsResponse {
  unreadNotifications: number;
  cartItems: number;
  unreadMessages: number;
  buyerActionable?: number;
  admin: {
    pendingListings: number;
    pendingMerchants: number;
    pendingReports: number;
    pendingPayments: number;
    openDisputes: number;
    pendingPhoneRequests: number;
    ordersAtHub: number;
    totalActionable: number;
  } | null;
}

/** A visitor who asked to sign in and waits for staff to check their message or call. */
export interface PendingPhoneRequest {
  reference: string;
  phoneE164: string;
  /** The member's name, or the note staff wrote on the invitation. */
  name: string | null;
  /** True when this phone already has an account. */
  isMember: boolean;
  /** True when this phone belongs to an admin account (only admins may confirm it). */
  isAdmin?: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface PendingPhoneRequestsResponse {
  items: PendingPhoneRequest[];
}

export interface AdminInvitationRow {
  id: string;
  note: string | null;
  createdAt: string | null;
  expiresAt: string | null;
  usedAt: string | null;
  revokedAt: string | null;
  status: 'active' | 'used' | 'revoked' | 'expired';
  claimedAlias: string | null;
  claimedPhoneMasked: string | null;
}

export interface AdminInvitationsResponse {
  items: AdminInvitationRow[];
}

export interface AdminSystemStatus {
  uptimeSeconds: number;
  version: string;
  nodeVersion: string;
  dataDirBytes: number | null;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
  dbSizeBytes: number;
  uploadsBytes: number;
  whatsappAutoVerifyConfigured?: boolean;
  pushConfigured?: boolean;
  maintenanceTokenConfigured?: boolean;
  operationalConfig?: {
    parcelDeliveryFeeAgorot: number;
    bankTransferFeeAgorot: number;
    inspectionDecisionHours: number;
    inspectionCompletionHours: number;
    acceptedOfferCheckoutHours: number;
    returnWindowHours: number;
    merchantReturnWindowHours?: number;
  };
  lastBackupAt: string | null;
}

export interface ThreadSummary {
  id: string;
  listingId: string;
  listingTitle: string;
  listingTitleAr: string;
  listingThumbUrl: string | null;
  listingChannel: 'personal' | 'merchant';
  buyerId: string;
  sellerId: string;
  counterpartyAlias: string;
  viewerRole: 'buyer' | 'seller';
  lastMessageBody: string | null;
  lastMessageAt: string | null;
  messageCount: number;
  /** Messages from the other side that this member has not opened yet. */
  unreadCount: number;
  updatedAt: string;
}
